const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// ---- Session store in SQLite (survives restarts) ----
class SqliteStore extends session.Store {
  get(sid, cb) {
    const r = db.prepare('SELECT sess, expires FROM sessions WHERE sid = ?').get(sid);
    if (!r || r.expires < Date.now()) return cb(null, null);
    try { cb(null, JSON.parse(r.sess)); } catch (e) { cb(e); }
  }
  set(sid, sess, cb) {
    const exp = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 864e5;
    db.prepare('INSERT OR REPLACE INTO sessions (sid,sess,expires) VALUES (?,?,?)').run(sid, JSON.stringify(sess), exp);
    cb && cb(null);
  }
  destroy(sid, cb) { db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid); cb && cb(null); }
}
if (!process.env.SESSION_SECRET) { console.error('SESSION_SECRET is not set. Refusing to start.'); process.exit(1); }
app.use(session({
  store: new SqliteStore(),
  secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 14, httpOnly: true, sameSite: 'lax', secure: 'auto' }
}));
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 36e5).unref();

const auth = (req, res, next) => (req.session && req.session.uid) ? next() : res.status(401).json({ error: 'Not signed in' });

// ---- Login (first run creates the one account) ----
const attempts = new Map();
function throttled(ip) {
  const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 8;
}
app.get('/api/auth/status', (req, res) => {
  const n = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  res.json({ needsSetup: n === 0, signedIn: !!(req.session && req.session.uid) });
});
app.post('/api/auth/setup', (req, res) => {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return res.status(403).json({ error: 'Already set up' });
  const { username, password } = req.body || {};
  if (!username || !password || password.length < 12) return res.status(400).json({ error: 'Username and a password of at least 12 characters are required' });
  const r = db.prepare('INSERT INTO users (username,password_hash) VALUES (?,?)').run(username.trim(), bcrypt.hashSync(password, 12));
  req.session.uid = r.lastInsertRowid;
  res.json({ ok: true });
});
app.post('/api/auth/login', (req, res) => {
  if (throttled(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' });
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get((username || '').trim());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) {
    attempts.get(req.ip).push(Date.now());
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  req.session.uid = u.id;
  res.json({ ok: true });
});
app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.post('/api/auth/password', auth, (req, res) => {
  const { current, next } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.uid);
  if (!u || !bcrypt.compareSync(current || '', u.password_hash)) return res.status(401).json({ error: 'Current password is wrong' });
  if (!next || next.length < 12) return res.status(400).json({ error: 'New password must be at least 12 characters' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 12), u.id);
  res.json({ ok: true });
});

// ---- Static ----
app.get('/', (req, res, next) => (req.session && req.session.uid) ? next() : res.redirect('/login.html'));
app.use('/vendor/chart.js', express.static(path.join(__dirname, 'node_modules/chart.js/dist/chart.umd.js')));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

// ---- Data API (whitelisted tables and columns) ----
const TABLES = {
  tools: ['name', 'cost', 'retail', 'unit', 'qty', 'addon', 'attach_pct', 'placeholder', 'notes', 'sort'],
  plans: ['name', 'category', 'unit', 'price', 'endpoints_per_unit', 'includes', 'placeholder', 'sort'],
  plan_costs: ['plan_id', 'label', 'amount', 'placeholder'],
  cost_items: ['label', 'kind', 'amount', 'category', 'notes', 'sort'],
  scenarios: ['name', 'use_payroll', 'target_endpoints', 'notes', 'sort'],
  roles: ['name', 'salary', 'sort'],
  mixes: ['name', 'sort']
};
const LINKS = {
  plan_tools: ['plan_id', 'tool_id', 'qty'],
  scenario_items: ['scenario_id', 'item_id'],
  scenario_roles: ['scenario_id', 'role_id', 'headcount'],
  mix_shares: ['mix_id', 'plan_id', 'share']
};
const SETTINGS = ['tax_markup', 'tax_setaside', 'burden', 'endpoint_steps', 'horizons', 'active_scenario', 'active_mix'];

function allData() {
  const out = {};
  for (const t of [...Object.keys(TABLES), ...Object.keys(LINKS)]) {
    out[t] = db.prepare(`SELECT * FROM ${t}${TABLES[t] && TABLES[t].includes('sort') ? ' ORDER BY sort, id' : ''}`).all();
  }
  out.settings = Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));
  return out;
}
app.get('/api/data', auth, (req, res) => res.json(allData()));
app.get('/api/export', auth, (req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="nextwave-pricing-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(allData());
});

app.put('/api/settings/:key', auth, (req, res) => {
  if (!SETTINGS.includes(req.params.key)) return res.status(400).json({ error: 'Unknown setting' });
  db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run(req.params.key, String(req.body.value));
  res.json({ ok: true });
});

app.post('/api/link/:table', auth, (req, res) => {
  const cols = LINKS[req.params.table];
  if (!cols) return res.status(404).json({ error: 'Unknown table' });
  const b = req.body || {};
  const [a, c, v] = cols;
  const t = req.params.table;
  if (b.remove) { db.prepare(`DELETE FROM ${t} WHERE ${a} = ? AND ${c} = ?`).run(b[a], b[c]); return res.json({ ok: true }); }
  if (v) db.prepare(`INSERT INTO ${t} (${a},${c},${v}) VALUES (?,?,?) ON CONFLICT(${a},${c}) DO UPDATE SET ${v} = excluded.${v}`).run(b[a], b[c], Number(b[v]) || 0);
  else db.prepare(`INSERT OR IGNORE INTO ${t} (${a},${c}) VALUES (?,?)`).run(b[a], b[c]);
  res.json({ ok: true });
});

app.post('/api/:table', auth, (req, res) => {
  const cols = TABLES[req.params.table];
  if (!cols) return res.status(404).json({ error: 'Unknown table' });
  const body = req.body || {};
  const use = cols.filter(c => body[c] !== undefined);
  const sql = use.length
    ? `INSERT INTO ${req.params.table} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`
    : `INSERT INTO ${req.params.table} DEFAULT VALUES`;
  try {
    const r = db.prepare(sql).run(...use.map(c => body[c]));
    res.json({ id: r.lastInsertRowid });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.patch('/api/:table/:id', auth, (req, res) => {
  const cols = TABLES[req.params.table];
  if (!cols) return res.status(404).json({ error: 'Unknown table' });
  const use = cols.filter(c => (req.body || {})[c] !== undefined);
  if (!use.length) return res.status(400).json({ error: 'Nothing to update' });
  db.prepare(`UPDATE ${req.params.table} SET ${use.map(c => c + ' = ?').join(',')} WHERE id = ?`).run(...use.map(c => req.body[c]), req.params.id);
  res.json({ ok: true });
});
app.delete('/api/:table/:id', auth, (req, res) => {
  if (!TABLES[req.params.table]) return res.status(404).json({ error: 'Unknown table' });
  db.prepare(`DELETE FROM ${req.params.table} WHERE id = ?`).run(req.params.id);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`NextWave Pricing listening on ${PORT}`));
