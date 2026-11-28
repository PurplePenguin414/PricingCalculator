const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dir = path.join(__dirname, 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new Database(path.join(dir, 'pricing.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS tools (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, cost REAL NOT NULL DEFAULT 0, retail REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'per endpoint', qty REAL NOT NULL DEFAULT 1,
  addon INTEGER NOT NULL DEFAULT 0, attach_pct REAL NOT NULL DEFAULT 0,
  placeholder INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'managed',
  unit TEXT NOT NULL DEFAULT 'endpoint', price REAL NOT NULL DEFAULT 0,
  endpoints_per_unit REAL NOT NULL DEFAULT 1, includes TEXT NOT NULL DEFAULT '',
  placeholder INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plan_tools (
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  tool_id INTEGER NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
  qty REAL NOT NULL DEFAULT 1, PRIMARY KEY (plan_id, tool_id)
);
CREATE TABLE IF NOT EXISTS plan_costs (
  id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'New cost', amount REAL NOT NULL DEFAULT 0, placeholder INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cost_items (
  id INTEGER PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'monthly',
  amount REAL NOT NULL DEFAULT 0, category TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scenarios (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, use_payroll INTEGER NOT NULL DEFAULT 0,
  target_endpoints REAL NOT NULL DEFAULT 30, notes TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scenario_items (
  scenario_id INTEGER NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES cost_items(id) ON DELETE CASCADE, PRIMARY KEY (scenario_id, item_id)
);
CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY, name TEXT NOT NULL, salary REAL NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS scenario_roles (
  scenario_id INTEGER NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  headcount REAL NOT NULL DEFAULT 0, PRIMARY KEY (scenario_id, role_id)
);
CREATE TABLE IF NOT EXISTS mixes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS mix_shares (
  mix_id INTEGER NOT NULL REFERENCES mixes(id) ON DELETE CASCADE,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  share REAL NOT NULL DEFAULT 0, PRIMARY KEY (mix_id, plan_id)
);
`);

function seed() {
  if (db.prepare('SELECT COUNT(*) c FROM tools').get().c > 0) return;
  const tx = db.transaction(() => {
    const set = db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)');
    set.run('tax_markup', '0.06');
    set.run('tax_setaside', '0.30');
    set.run('burden', '1.4');
    set.run('endpoint_steps', '30,50,75,100,125,150');
    set.run('horizons', '1,3,5,10');

    // ---- Tools (cost = what you pay per month, retail = add-on price) ----
    const T = db.prepare('INSERT INTO tools (name,cost,retail,unit,qty,addon,attach_pct,placeholder,notes,sort) VALUES (?,?,?,?,?,?,?,?,?,?)');
    const tid = {};
    const tools = [
      // name, cost, retail, unit, qty, addon, attach, placeholder, notes
      ['Huntress EDR', 5.00, 11.69, 'per endpoint', 1, 1, 0, 0, 'Included in every plan per the flyer. Retail carried over from the old master plan.'],
      ['Huntress Security Awareness Training (SAT)', 2.08, 2.70, 'per endpoint', 1, 1, 0, 0, 'Included in Plus and up per the flyer.'],
      ['Huntress ITDR', 4.80, 6.24, 'per endpoint', 1, 1, 0, 0, 'Add-on per the flyer. Not in any plan by default.'],
      ['SentinelOne EDR', 3.60, 8.33, 'per endpoint', 1, 1, 0, 0, 'Add-on per the flyer.'],
      ['Acronis Backup - Workstation', 6.39, 9.14, 'per endpoint', 1, 1, 0, 0, 'Retail carried over from the old master plan.'],
      ['Acronis Backup - Microsoft 365', 1.28, 1.83, 'per endpoint', 1, 1, 0, 0, 'Retail carried over from the old master plan.'],
      ['Acronis Cloud Storage (per GB)', 0.17, 0.24, 'per GB', 250, 1, 0, 0, 'Qty is GB per customer endpoint.'],
      ['Acronis Backup - Server', 0, 0, 'per server', 1, 1, 0, 1, 'PLACEHOLDER: enter your cost and retail.'],
      ['Microsoft 365 licensing', 0, 0, 'per user', 1, 1, 0, 1, 'PLACEHOLDER: enter your cost and retail.'],
      ['Bitdefender GravityZone', 2.40, 3.12, 'per endpoint', 1, 0, 0, 0, 'Old master plan only. Not on the new flyer.'],
      ['Spam filtering', 0, 0, 'per user', 1, 0, 0, 1, 'PLACEHOLDER: included in Professional and up. Enter your real cost.']
    ];
    tools.forEach((t, i) => { tid[t[0]] = T.run(...t, i).lastInsertRowid; });

    // ---- Plans (from the new flyer) ----
    const P = db.prepare('INSERT INTO plans (name,category,unit,price,endpoints_per_unit,includes,placeholder,sort) VALUES (?,?,?,?,?,?,?,?)');
    const PT = db.prepare('INSERT INTO plan_tools (plan_id,tool_id,qty) VALUES (?,?,1)');
    const PC = db.prepare('INSERT INTO plan_costs (plan_id,label,amount,placeholder) VALUES (?,?,?,?)');
    const edr = tid['Huntress EDR'], sat = tid['Huntress Security Awareness Training (SAT)'], spam = tid['Spam filtering'];
    const mk = (name, cat, unit, price, eppu, inc, ph, tl, costs, sort) => {
      const id = P.run(name, cat, unit, price, eppu, inc, ph, sort).lastInsertRowid;
      tl.forEach(t => PT.run(id, t));
      costs.forEach(c => PC.run(id, c[0], c[1], c[2]));
      return id;
    };
    const basic = mk('Basic', 'managed', 'endpoint', 24.99, 1, '24/7 remote monitoring\nManaged antivirus\n24/7 ticket portal\nHands-on support billed as needed\nHuntress EDR included', 0, [edr], [], 0);
    const plus = mk('Plus', 'managed', 'endpoint', 44.99, 1, 'Everything in Basic\nFree user add/removals\nHuntress Security Awareness Training', 0, [edr, sat], [], 1);
    const pro = mk('Professional', 'managed', 'endpoint', 54.99, 1, 'Everything in Plus\nSpam filtering and phishing training\nQuarterly on-site security audits', 1, [edr, sat, spam], [['Quarterly on-site audit labor (placeholder)', 0, 1]], 2);
    const comp = mk('Complete', 'managed', 'user', 74.99, 1.5, 'Everything in Professional\nUnlimited remote support\nMonthly on-site maintenance visits', 1, [edr, sat, spam], [['Unlimited remote support labor (placeholder)', 0, 1], ['Monthly on-site visit labor (placeholder)', 0, 1]], 3);
    const s1 = mk('Server - Basic', 'server', 'server', 49.99, 1, 'Per server per month', 1, [edr], [['Server tooling and labor (placeholder)', 0, 1]], 4);
    const s2 = mk('Server - Plus', 'server', 'server', 89.99, 1, 'Per server per month', 1, [edr, sat], [['Server tooling and labor (placeholder)', 0, 1]], 5);
    const s3 = mk('Server - Professional', 'server', 'server', 109.99, 1, 'Per server per month', 1, [edr, sat, spam], [['Server tooling and labor (placeholder)', 0, 1]], 6);
    const s4 = mk('Server - Complete', 'server', 'server', 149.99, 1, 'Per server per month', 1, [edr, sat, spam], [['Server tooling and labor (placeholder)', 0, 1]], 7);

    // ---- Operating cost items (from the old master plan) ----
    const C = db.prepare('INSERT INTO cost_items (label,kind,amount,category,notes,sort) VALUES (?,?,?,?,?,?)');
    const cid = {};
    const items = [
      ['Michigan LLC Formation', 'startup', 50, 'Legal/Compliance', 'LARA filing fee (one-time, not in monthly totals)'],
      ['LLC Annual Renewal (Michigan)', 'annual', 25, 'Legal/Compliance', 'LARA Annual Report'],
      ['Domain #1 + Privacy Protection', 'annual', 44.04, 'Infrastructure', 'Domain'],
      ['CPA - Taxes', 'annual', 750, 'Accounting', 'Est. $500-$1000'],
      ['Business Email Hosting', 'monthly', 24.46, 'Infrastructure', '1 BB 1 BP licenses'],
      ['IONOS VPS01', 'monthly', 8, 'Infrastructure', 'GLPI server'],
      ['IONOS VPS02', 'monthly', 15, 'Infrastructure', 'TRMM server'],
      ['QuickBooks (Online Simple Start/Plus)', 'monthly', 21.20, 'Accounting', '$20 + 6% tax'],
      ['TRMM Tier 1', 'monthly', 55, 'Infrastructure', 'TRMM code signing'],
      ['Verizon Business Phone Line', 'monthly', 50, 'Infrastructure', ''],
      ['ScreenConnect Standard', 'monthly', 45, 'Infrastructure', ''],
      ['Insurance', 'monthly', 212.50, 'Legal/Compliance', '']
    ];
    items.forEach((it, i) => { cid[it[0]] = C.run(...it, i).lastInsertRowid; });
    // Old "Current Budget" differences (kept as extra items only used by that scenario)
    const oldDomain = C.run('Domain #1 + Privacy Protection (old price)', 'annual', 23.19, 'Infrastructure', 'Current budget value', 100).lastInsertRowid;
    const oldEmail = C.run('Business Email Hosting (old, 2 BB licenses)', 'monthly', 9.24, 'Infrastructure', 'Current budget value', 101).lastInsertRowid;

    // ---- Roles / payroll ----
    const R = db.prepare('INSERT INTO roles (name,salary,sort) VALUES (?,?,?)');
    const roles = [['Help Desk', 42000], ['Level I Tech', 47500], ['Level II Tech / Account Manager', 65000], ['Engineer', 95000],
      ['New Client Ambassador', 71000], ['Sales Manager', 124500], ['Service Manager', 135500], ['CEO', 124000]];
    const rid = roles.map((r, i) => R.run(r[0], r[1], i).lastInsertRowid);
    const heads = [2, 4, 2, 2, 1, 1, 1, 0];

    // ---- Scenarios ----
    const S = db.prepare('INSERT INTO scenarios (name,use_payroll,target_endpoints,notes,sort) VALUES (?,?,?,?,?)');
    const SI = db.prepare('INSERT INTO scenario_items (scenario_id,item_id) VALUES (?,?)');
    const SR = db.prepare('INSERT INTO scenario_roles (scenario_id,role_id,headcount) VALUES (?,?,?)');
    const sCur = S.run('Current (solo)', 0, 20, 'Old "Current Budget" sheet', 0).lastInsertRowid;
    const sFut = S.run('Future (solo, fuller stack)', 0, 30, 'Old "Future Budget" sheet', 1).lastInsertRowid;
    const sEmp = S.run('Future with employees', 1, 3500, 'Old "Future Budget With Employees" sheet', 2).lastInsertRowid;
    ['Michigan LLC Formation', 'LLC Annual Renewal (Michigan)'].forEach(n => SI.run(sCur, cid[n]));
    SI.run(sCur, oldDomain); SI.run(sCur, oldEmail);
    ['IONOS VPS01', 'IONOS VPS02', 'QuickBooks (Online Simple Start/Plus)'].forEach(n => SI.run(sCur, cid[n]));
    Object.values(cid).forEach(id => SI.run(sFut, id));
    Object.values(cid).forEach(id => SI.run(sEmp, id));
    rid.forEach((id, i) => SR.run(sEmp, id, heads[i]));
    rid.forEach(id => { SR.run(sCur, id, 0); SR.run(sFut, id, 0); });

    // ---- Mixes ----
    const M = db.prepare('INSERT INTO mixes (name,sort) VALUES (?,?)');
    const MS = db.prepare('INSERT INTO mix_shares (mix_id,plan_id,share) VALUES (?,?,?)');
    const mixes = [
      ['Favor cheapest plans', [60, 25, 10, 5], 3],
      ['Even split', [25, 25, 25, 25], 3],
      ['Favor most expensive plans', [5, 15, 30, 50], 3]
    ];
    mixes.forEach((m, i) => {
      const id = M.run(m[0], i).lastInsertRowid;
      [basic, plus, pro, comp].forEach((pid, j) => MS.run(id, pid, m[1][j]));
      [s1, s2, s3, s4].forEach(pid => MS.run(id, pid, 0));
    });
  });
  tx();
}
seed();
module.exports = db;
