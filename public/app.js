let D = null, view = 'dashboard', charts = [], focusKey = null;
const VIEWS = [['dashboard', 'Dashboard'], ['plans', 'Plans & Pricing'], ['tools', 'Tools & Add-ons'], ['costs', 'Operating Costs'],
  ['breakeven', 'Breakevens'], ['projections', 'Projections'], ['mixes', 'Mixed Plans'], ['settings', 'Settings']];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = n => !isFinite(n) ? 'n/a' : (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => !isFinite(n) ? 'n/a' : (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const pct = n => !isFinite(n) ? 'n/a' : (n * 100).toFixed(1) + '%';
const cnt = n => !isFinite(n) ? 'n/a' : Math.round(n * 10) / 10 === Math.round(n) ? String(Math.round(n)) : (Math.round(n * 10) / 10).toString();
const PALETTE = ['#60a5fa', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb923c', '#22d3ee', '#f87171'];

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { location.href = '/login.html'; throw new Error('auth'); }
  return r.json();
}
async function load() { D = await api('GET', '/api/data'); }
const setting = (k, d) => (D.settings[k] !== undefined ? D.settings[k] : d);

// ---------- ui helpers ----------
function fi(table, id, field, val, o = {}) {
  const type = o.type || 'number', fk = `${table}:${id}:${field}`;
  if (type === 'checkbox') return `<input type="checkbox" data-t="${table}" data-id="${id}" data-f="${field}" data-fk="${fk}" ${val ? 'checked' : ''}>`;
  if (type === 'select') return `<select data-t="${table}" data-id="${id}" data-f="${field}" data-fk="${fk}">${o.opts.map(x => `<option value="${esc(x[0])}" ${x[0] === val ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`;
  if (type === 'textarea') return `<textarea data-t="${table}" data-id="${id}" data-f="${field}" data-fk="${fk}">${esc(val)}</textarea>`;
  return `<input type="${type}" ${type === 'number' ? 'step="any"' : ''} value="${esc(val)}" data-t="${table}" data-id="${id}" data-f="${field}" data-fk="${fk}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`;
}
const si = (key, val, o = {}) => `<input ${o.num ? 'type="number" step="any"' : 'type="text"'} value="${esc(val)}" data-s="${key}" data-fk="s:${key}">`;
const lk = (tbl, a, b, rem, val, field) => `<input type="number" step="any" value="${esc(val)}" data-lk="${tbl}" data-a="${a}" data-b="${b}" data-v="${field}" data-fk="lk:${tbl}:${a}:${b}">`;
const lkCheck = (tbl, a, b, on) => `<input type="checkbox" ${on ? 'checked' : ''} data-lk="${tbl}" data-a="${a}" data-b="${b}" data-fk="lc:${tbl}:${a}:${b}">`;
const addBtn = (table, def, label) => `<button class="btn" data-add="${table}" data-def='${esc(JSON.stringify(def))}'>+ ${label}</button>`;
const delBtn = (table, id) => `<button class="btn d" data-del="${table}:${id}" title="Delete">Delete</button>`;

function selectors() {
  const sc = D.scenarios.find(s => String(s.id) === setting('active_scenario')) || D.scenarios[0];
  const mx = D.mixes.find(m => String(m.id) === setting('active_mix')) || D.mixes[0];
  return { sc, mx };
}
function scenarioPicker(sc) {
  return `<div class="row"><label>Operating cost scenario</label><select data-s="active_scenario" data-fk="s:active_scenario" style="width:auto">${D.scenarios.map(s => `<option value="${s.id}" ${sc && s.id === sc.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>`;
}
function downloadCsv(name, headers, rows) {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [headers.map(q).join(','), ...rows.map(r => r.map(q).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click();
}
const csvStore = {};

// ---------- views ----------
function vDashboard() {
  const { sc } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  const be = D.plans.map(p => ({ p, b: Calc.breakeven(D, p, ops) }));
  const managed = be.filter(x => x.p.category === 'managed');
  const cheapest = managed.slice().sort((a, b) => a.b.epsAfterTax - b.b.epsAfterTax)[0];
  const ph = [
    ...D.tools.filter(t => t.placeholder).map(t => `Tool: ${t.name}`),
    ...D.plans.filter(p => p.placeholder).map(p => `Plan costs: ${p.name}`),
    ...D.plan_costs.filter(c => c.placeholder).map(c => `${(D.plans.find(p => p.id === c.plan_id) || {}).name}: ${c.label}`)
  ];
  const kpi = (l, v, n) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="n">${n || ''}</div></div>`;
  return `<h2>Dashboard</h2><p class="sub">Everything here recalculates from your prices, tool costs and operating costs.</p>${scenarioPicker(sc)}
  <div class="grid">
    ${kpi('Operating costs / month', money(ops.perMonth), money0(ops.perYear) + ' per year')}
    ${kpi('Gross margin needed / month', money(ops.grossNeededMonth), 'covers ops after the ' + pct(S.setaside) + ' tax set-aside')}
    ${kpi('Target endpoints', cnt(sc.target_endpoints), 'minimum ' + money(ops.minPerEp) + ' per endpoint / month')}
    ${cheapest ? kpi('Fastest breakeven', cheapest.p.name, cnt(cheapest.b.epsAfterTax) + ' endpoints') : ''}
  </div>
  <div class="card"><h3>Breakeven endpoints by plan</h3><div class="chart"><canvas id="c1"></canvas></div></div>
  <div class="card"><h3>Yearly profit after tax set-aside (1 year horizon) at each endpoint count</h3><div class="chart"><canvas id="c2"></canvas></div></div>
  <div class="card"><h3>Per plan economics (per unit per month)</h3><div class="scroll"><table><tr><th>Plan</th><th class="r">Price</th><th class="r">Billed (+${pct(S.markup)})</th><th class="r">Cost</th><th class="r">Margin</th><th class="r">Margin %</th><th class="r">Breakeven</th></tr>
  ${be.map(({ p, b }) => `<tr><td>${esc(p.name)} <span class="pill">${esc(p.unit)}</span></td><td class="num">${money(p.price)}</td><td class="num">${money(b.billed)}</td><td class="num">${money(b.cost)}</td><td class="num ${b.margin < 0 ? 'bad' : ''}">${money(b.margin)}</td><td class="num">${pct(b.marginPct)}</td><td class="num">${cnt(b.epsAfterTax)} endpoint${b.epsAfterTax === 1 ? '' : 's'}</td></tr>`).join('')}</table></div></div>
  ${ph.length ? `<div class="card"><h3 class="warn">Placeholders still at $0 (${ph.length})</h3><p class="sub" style="margin:0">Fill these in so margins are real: ${ph.map(esc).join('; ')}.</p></div>` : ''}`;
}
function afterDashboard() {
  const { sc } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  const grid = '#333', txt = '#9a9a9a';
  const base = { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#f0f0f0' } } }, scales: { x: { ticks: { color: txt }, grid: { color: grid } }, y: { ticks: { color: txt }, grid: { color: grid } } } };
  const be = D.plans.map(p => Calc.breakeven(D, p, ops));
  charts.push(new Chart($('#c1'), { type: 'bar', data: { labels: D.plans.map(p => p.name), datasets: [{ label: 'Endpoints to cover ops after set-aside', data: be.map(b => isFinite(b.epsAfterTax) ? b.epsAfterTax : 0), backgroundColor: D.plans.map((p, i) => PALETTE[i % 8]) }] }, options: { ...base, plugins: { legend: { display: false } }, scales: { ...base.scales, y: { ...base.scales.y, ticks: { color: txt, precision: 0 } } } } }));
  const managed = D.plans.filter(p => p.category === 'managed');
  charts.push(new Chart($('#c2'), { type: 'line', data: { labels: S.steps, datasets: managed.map((p, i) => ({ label: p.name, data: Calc.planProjection(D, p, ops, 1, false).map(r => Math.round(r.remaining)), borderColor: PALETTE[i % 8], backgroundColor: PALETTE[i % 8], tension: .2 })) }, options: { ...base, scales: { ...base.scales, x: { ...base.scales.x, title: { display: true, text: 'Endpoints', color: txt } } } } }));
}

function vPlans() {
  const S = Calc.settings(D);
  const cards = D.plans.map(p => {
    const e = Calc.planEcon(D, p);
    const pt = D.plan_tools.filter(x => x.plan_id === p.id);
    const costs = D.plan_costs.filter(c => c.plan_id === p.id);
    return `<div class="card ${p.placeholder ? 'ph-in' : ''}" style="margin:0">
    <div class="row"><div style="flex:1">${fi('plans', p.id, 'name', p.name, { type: 'text' })}</div>${p.placeholder ? '<span class="pill ph">cost basis is a placeholder</span>' : ''}</div>
    <div class="row"><label>Type</label>${fi('plans', p.id, 'category', p.category, { type: 'select', opts: [['managed', 'Managed IT'], ['server', 'Server']] })}
      <label>Billed per</label>${fi('plans', p.id, 'unit', p.unit, { type: 'text' })}</div>
    <div class="row"><label>Price / month</label><div style="width:120px">${fi('plans', p.id, 'price', p.price)}</div>
      <label>Endpoints per ${esc(p.unit)}</label><div style="width:110px">${fi('plans', p.id, 'endpoints_per_unit', p.endpoints_per_unit)}</div></div>
    <label class="mut" style="font-size:13px">What's included (one per line)</label>${fi('plans', p.id, 'includes', p.includes, { type: 'textarea' })}
    <h3 style="margin-top:12px">Tools in this plan <span class="mut" style="font-weight:400">(cost per endpoint)</span></h3>
    <table>${D.tools.map(t => { const l = pt.find(x => x.tool_id === t.id); return `<tr><td style="width:30px">${lkCheck('plan_tools', 'plan_id:' + p.id, 'tool_id:' + t.id, !!l)}</td><td>${esc(t.name)}</td><td class="num mut">${money(t.cost)}</td><td style="width:80px">${l ? lk('plan_tools', 'plan_id:' + p.id, 'tool_id:' + t.id, 0, l.qty, 'qty') : ''}</td></tr>`; }).join('')}</table>
    <h3 style="margin-top:12px">Other costs (per ${esc(p.unit)} per month)</h3>
    <table>${costs.map(c => `<tr class="${c.placeholder ? 'ph-in' : ''}"><td style="min-width:150px">${fi('plan_costs', c.id, 'label', c.label, { type: 'text' })}</td><td style="width:110px">${fi('plan_costs', c.id, 'amount', c.amount)}</td><td style="width:30px">${fi('plan_costs', c.id, 'placeholder', c.placeholder, { type: 'checkbox' })}</td><td style="width:70px">${delBtn('plan_costs', c.id)}</td></tr>`).join('')}</table>
    <div class="row" style="margin-top:8px">${addBtn('plan_costs', { plan_id: p.id, label: 'New cost', amount: 0 }, 'Add cost line')}<span class="mut" style="font-size:12px">checkbox = still a placeholder</span></div>
    <table style="margin-top:6px"><tr><td>Billed price (+${pct(S.markup)})</td><td class="num">${money(e.billed)}</td></tr><tr><td>Cost per ${esc(p.unit)}</td><td class="num">${money(e.cost)}</td></tr>
    <tr class="tot"><td>Margin per ${esc(p.unit)}</td><td class="num ${e.margin < 0 ? 'bad' : 'good'}">${money(e.margin)} (${pct(e.marginPct)})</td></tr></table>
    <div class="row" style="margin-top:10px"><label><input type="checkbox" data-t="plans" data-id="${p.id}" data-f="placeholder" data-fk="plans:${p.id}:ph" ${p.placeholder ? 'checked' : ''}> placeholder numbers</label>${delBtn('plans', p.id)}</div>
    </div>`;
  }).join('');
  return `<h2>Plans & Pricing</h2><p class="sub">Change a price, what a plan includes, or which tools it uses, and every other page updates. Prices start from your new flyer.</p>
  <div class="row">${addBtn('plans', { name: 'New plan', price: 0 }, 'Add plan')}</div><div class="plans">${cards}</div>`;
}

function vTools() {
  return `<h2>Tools & Add-ons</h2><p class="sub">Your cost is what you pay per month. Retail is what you charge if you sell it as an add-on. Cloud storage uses a quantity (GB per endpoint).</p>
  <div class="row">${addBtn('tools', { name: 'New tool' }, 'Add tool')}</div>
  <div class="card scroll"><table><tr><th>Tool</th><th class="r">My cost</th><th class="r">Add-on retail</th><th>Unit</th><th class="r">Qty</th><th>Add-on</th><th>Placeholder</th><th>Notes</th><th></th></tr>
  ${D.tools.map(t => `<tr class="${t.placeholder ? 'ph-in' : ''}"><td style="min-width:200px">${fi('tools', t.id, 'name', t.name, { type: 'text' })}</td><td>${fi('tools', t.id, 'cost', t.cost)}</td><td>${fi('tools', t.id, 'retail', t.retail)}</td><td>${fi('tools', t.id, 'unit', t.unit, { type: 'text' })}</td><td>${fi('tools', t.id, 'qty', t.qty)}</td><td>${fi('tools', t.id, 'addon', t.addon, { type: 'checkbox' })}</td><td>${fi('tools', t.id, 'placeholder', t.placeholder, { type: 'checkbox' })}</td><td style="min-width:220px">${fi('tools', t.id, 'notes', t.notes, { type: 'text' })}</td><td>${delBtn('tools', t.id)}</td></tr>`).join('')}</table></div>
  <h3>Add-on margin</h3><p class="sub">Attach rate is the % of your endpoints that buy the add-on. It feeds the projections when "include add-ons" is on.</p>
  <div class="card scroll"><table><tr><th>Add-on</th><th class="r">Cost</th><th class="r">Retail (+tax)</th><th class="r">Margin</th><th class="r">Margin %</th><th class="r">Attach rate %</th></tr>
  ${D.tools.filter(t => t.addon).map(t => { const S = Calc.settings(D); const r = t.retail * (1 + S.markup), m = (r - t.cost) * t.qty; return `<tr><td>${esc(t.name)}</td><td class="num">${money(t.cost * t.qty)}</td><td class="num">${money(r * t.qty)}</td><td class="num ${m < 0 ? 'bad' : ''}">${money(m)}</td><td class="num">${pct(r ? (r - t.cost) / r : 0)}</td><td style="width:120px">${fi('tools', t.id, 'attach_pct', t.attach_pct)}</td></tr>`; }).join('')}</table></div>`;
}

function vCosts() {
  const { sc } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  const inSc = new Set(D.scenario_items.filter(x => x.scenario_id === sc.id).map(x => x.item_id));
  const kinds = [['startup', 'One-time startup'], ['annual', 'Annual'], ['monthly', 'Monthly']];
  const itemRow = i => `<tr><td style="width:30px">${lkCheck('scenario_items', 'scenario_id:' + sc.id, 'item_id:' + i.id, inSc.has(i.id))}</td><td style="min-width:200px">${fi('cost_items', i.id, 'label', i.label, { type: 'text' })}</td><td>${fi('cost_items', i.id, 'kind', i.kind, { type: 'select', opts: kinds })}</td><td style="width:120px">${fi('cost_items', i.id, 'amount', i.amount)}</td><td class="num mut">${money(i.kind === 'monthly' ? i.amount : i.kind === 'annual' ? i.amount / 12 : 0)}/mo</td><td>${fi('cost_items', i.id, 'category', i.category, { type: 'text' })}</td><td style="min-width:160px">${fi('cost_items', i.id, 'notes', i.notes, { type: 'text' })}</td><td>${delBtn('cost_items', i.id)}</td></tr>`;
  return `<h2>Operating Costs</h2><p class="sub">Each scenario picks which cost lines apply (tick the box) and, optionally, a payroll plan. This replaces your Current / Future / Future With Employees sheets.</p>
  <div class="tabs">${D.scenarios.map(s => `<button class="${s.id === sc.id ? 'on' : ''}" data-pick="${s.id}">${esc(s.name)}</button>`).join('')}${addBtn('scenarios', { name: 'New scenario' }, 'Scenario')}</div>
  <div class="card"><div class="row"><div style="flex:1;min-width:200px">${fi('scenarios', sc.id, 'name', sc.name, { type: 'text' })}</div>
  <label>Target endpoints</label><div style="width:110px">${fi('scenarios', sc.id, 'target_endpoints', sc.target_endpoints)}</div>
  <label><input type="checkbox" data-t="scenarios" data-id="${sc.id}" data-f="use_payroll" data-fk="sc:pay" ${sc.use_payroll ? 'checked' : ''}> include payroll</label>${delBtn('scenarios', sc.id)}</div>
  <div class="row"><div style="flex:1">${fi('scenarios', sc.id, 'notes', sc.notes, { type: 'text', ph: 'Notes' })}</div></div></div>
  <div class="grid">
    <div class="kpi"><div class="l">Monthly costs</div><div class="v">${money(ops.monthly)}</div></div>
    <div class="kpi"><div class="l">Annual costs (per month)</div><div class="v">${money(ops.annual / 12)}</div><div class="n">${money(ops.annual)} per year</div></div>
    ${sc.use_payroll ? `<div class="kpi"><div class="l">Payroll (${cnt(ops.headcount)} people)</div><div class="v">${money0(ops.payroll)}</div><div class="n">per year, incl. ${S.burden}x burden</div></div>` : ''}
    <div class="kpi"><div class="l">Total operating costs</div><div class="v">${money(ops.perMonth)}</div><div class="n">${money(ops.perYear)} per year</div></div>
    <div class="kpi"><div class="l">One-time startup</div><div class="v">${money(ops.startup)}</div><div class="n">not in monthly totals</div></div>
    <div class="kpi"><div class="l">Gross revenue needed</div><div class="v">${money(ops.grossNeededMonth)}</div><div class="n">per month, with ${pct(S.setaside)} set aside</div></div>
    <div class="kpi"><div class="l">Minimum $ per endpoint</div><div class="v">${money(ops.minPerEp)}</div><div class="n">at ${cnt(sc.target_endpoints)} endpoints</div></div>
  </div>
  <div class="card scroll"><h3>Cost lines <span class="mut" style="font-weight:400">(tick = used in this scenario)</span></h3><table><tr><th></th><th>Item</th><th>Type</th><th class="r">Amount</th><th class="r">Monthly equiv.</th><th>Category</th><th>Notes</th><th></th></tr>${D.cost_items.map(itemRow).join('')}</table>
  <div class="row" style="margin-top:8px">${addBtn('cost_items', { label: 'New cost', kind: 'monthly', amount: 0 }, 'Add cost line')}</div></div>
  ${sc.use_payroll ? `<div class="card scroll"><h3>Payroll</h3><table><tr><th>Role</th><th class="r">Salary</th><th class="r">Headcount (this scenario)</th><th class="r">Loaded cost / yr</th><th></th></tr>
  ${D.roles.map(r => { const h = D.scenario_roles.find(x => x.scenario_id === sc.id && x.role_id === r.id); return `<tr><td>${fi('roles', r.id, 'name', r.name, { type: 'text' })}</td><td style="width:130px">${fi('roles', r.id, 'salary', r.salary)}</td><td style="width:130px">${lk('scenario_roles', 'scenario_id:' + sc.id, 'role_id:' + r.id, 0, h ? h.headcount : 0, 'headcount')}</td><td class="num">${money0(r.salary * (h ? h.headcount : 0) * S.burden)}</td><td>${delBtn('roles', r.id)}</td></tr>`; }).join('')}
  <tr class="tot"><td>Total</td><td></td><td class="num">${cnt(ops.headcount)}</td><td class="num">${money0(ops.payroll)}</td><td></td></tr></table>
  <div class="row" style="margin-top:8px">${addBtn('roles', { name: 'New role', salary: 0 }, 'Add role')}<span class="mut">Burden multiplier is in Settings.</span></div></div>` : ''}`;
}

function vBreakeven() {
  const { sc } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  const rows = D.plans.map(p => ({ p, b: Calc.breakeven(D, p, ops) }));
  csvStore.be = [['Plan', 'Unit', 'Price', 'Billed', 'Cost', 'Margin', 'Units to cover ops', 'Endpoints to cover ops', 'Units after set-aside', 'Endpoints after set-aside'],
    rows.map(({ p, b }) => [p.name, p.unit, p.price, b.billed.toFixed(2), b.cost.toFixed(2), b.margin.toFixed(2), b.unitsPlain, b.epsPlain, b.unitsAfterTax, b.epsAfterTax])];
  const mixRows = D.mixes.map(m => ({ m, b: Calc.mixBreakeven(D, m, ops) }));
  return `<h2>Breakevens</h2><p class="sub">How many customers each plan needs to cover <b>${esc(sc.name)}</b> operating costs of ${money(ops.perMonth)} per month. "After set-aside" also covers the ${pct(S.setaside)} you save for taxes.</p>${scenarioPicker(sc)}
  <div class="card scroll"><table><tr><th>Plan</th><th class="r">Billed</th><th class="r">Cost</th><th class="r">Margin</th><th class="r">Units to cover ops</th><th class="r">Units after set-aside</th><th class="r">Endpoints after set-aside</th></tr>
  ${rows.map(({ p, b }) => `<tr><td>${esc(p.name)}</td><td class="num">${money(b.billed)}</td><td class="num">${money(b.cost)}</td><td class="num ${b.margin < 0 ? 'bad' : ''}">${money(b.margin)}</td><td class="num">${cnt(b.unitsPlain)} ${esc(p.unit)}s</td><td class="num">${cnt(b.unitsAfterTax)} ${esc(p.unit)}s</td><td class="num"><b>${cnt(b.epsAfterTax)}</b></td></tr>`).join('')}</table>
  <div class="row" style="margin-top:10px"><button class="btn" data-csv="be" data-name="breakevens.csv">Download CSV</button></div></div>
  <div class="card scroll"><h3>Mixed plans</h3><table><tr><th>Mix</th><th class="r">Margin per endpoint</th><th class="r">Endpoints to cover ops</th><th class="r">Endpoints after set-aside</th></tr>
  ${mixRows.map(({ m, b }) => `<tr><td>${esc(m.name)}</td><td class="num">${money(b.marginPerEp)}</td><td class="num">${cnt(b.epsPlain)}</td><td class="num"><b>${cnt(b.epsAfterTax)}</b></td></tr>`).join('')}</table></div>`;
}

function projTable(rows) {
  return `<table><tr><th class="r">Endpoints</th><th class="r">Revenue / mo</th><th class="r">Tool cost / mo</th><th class="r">Ops / mo</th><th class="r">Gross profit / mo</th><th class="r">Yearly profit</th><th class="r">Tax set-aside</th><th class="r">Remaining</th><th class="r">Profit %</th></tr>
  ${rows.map(r => `<tr><td class="num">${cnt(r.endpoints)}</td><td class="num">${money(r.rev)}</td><td class="num">${money(r.toolCost)}</td><td class="num">${money(r.ops)}</td><td class="num ${r.gp < 0 ? 'bad' : ''}">${money(r.gp)}</td><td class="num ${r.yearly < 0 ? 'bad' : ''}">${money0(r.yearly)}</td><td class="num">${money0(r.tax)}</td><td class="num">${money0(r.remaining)}</td><td class="num">${pct(r.pct)}</td></tr>`).join('')}</table>`;
}
let projH = null, projAdd = false;
function vProjections() {
  const { sc } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  if (!projH || !S.horizons.includes(projH)) projH = S.horizons[0];
  csvStore.pr = [['Plan', 'Endpoints', 'Revenue/mo', 'Tool cost/mo', 'Ops/mo', 'Gross profit/mo', 'Yearly profit', 'Tax set-aside', 'Remaining', 'Profit %'], []];
  const blocks = D.plans.map(p => {
    const rows = Calc.planProjection(D, p, ops, projH, projAdd);
    rows.forEach(r => csvStore.pr[1].push([p.name, r.endpoints, r.rev.toFixed(2), r.toolCost.toFixed(2), r.ops.toFixed(2), r.gp.toFixed(2), r.yearly.toFixed(2), r.tax.toFixed(2), r.remaining.toFixed(2), (r.pct * 100).toFixed(1)]));
    return `<div class="card scroll"><h3>${esc(p.name)} <span class="mut" style="font-weight:400">${money(p.price)} per ${esc(p.unit)}</span></h3>${projTable(rows)}</div>`;
  }).join('');
  return `<h2>Projections</h2><p class="sub">Revenue, profit and tax set-aside at each endpoint count. The horizon multiplies the endpoint counts (1 year = ${S.steps.join(', ')}; 10 years = ${S.steps.map(s => s * 10).join(', ')}). Endpoint counts and horizons are in Settings.</p>
  ${scenarioPicker(sc)}<div class="row"><div class="tabs" style="margin:0">${S.horizons.map(h => `<button class="${h === projH ? 'on' : ''}" data-h="${h}">${h} year${h > 1 ? 's' : ''}</button>`).join('')}</div>
  <label><input type="checkbox" id="projAdd" ${projAdd ? 'checked' : ''}> include add-ons (attach rates on Tools page)</label><button class="btn" data-csv="pr" data-name="projections.csv">Download CSV</button></div>${blocks}`;
}

let mixH = null;
function vMixes() {
  const { sc, mx } = selectors(); const ops = Calc.scenarioOps(D, sc); const S = Calc.settings(D);
  if (!mx) return '<h2>Mixed Plans</h2>' + addBtn('mixes', { name: 'New mix' }, 'Add mix');
  if (!mixH || !S.horizons.includes(mixH)) mixH = S.horizons[0];
  const shares = D.mix_shares.filter(s => s.mix_id === mx.id);
  const managedTotal = D.plans.filter(p => p.category === 'managed').reduce((t, p) => t + ((shares.find(s => s.plan_id === p.id) || {}).share || 0), 0);
  const rows = Calc.mixProjection(D, mx, ops, mixH, projAdd);
  const mb = Calc.mixBreakeven(D, mx, ops);
  csvStore.mx = [['Mix', 'Endpoints', 'Revenue/mo', 'Tool cost/mo', 'Ops/mo', 'Gross profit/mo', 'Yearly profit', 'Tax set-aside', 'Remaining', 'Profit %'],
    rows.map(r => [mx.name, r.endpoints, r.rev.toFixed(2), r.toolCost.toFixed(2), r.ops.toFixed(2), r.gp.toFixed(2), r.yearly.toFixed(2), r.tax.toFixed(2), r.remaining.toFixed(2), (r.pct * 100).toFixed(1)])];
  return `<h2>Mixed Plans</h2><p class="sub">What happens when customers are spread across plans. Managed plan shares are the % of endpoints on each plan. Server shares are servers per 100 endpoints.</p>
  ${scenarioPicker(sc)}
  <div class="tabs">${D.mixes.map(m => `<button class="${m.id === mx.id ? 'on' : ''}" data-pickmix="${m.id}">${esc(m.name)}</button>`).join('')}${addBtn('mixes', { name: 'New mix' }, 'Mix')}</div>
  <div class="card"><div class="row"><div style="flex:1;min-width:200px">${fi('mixes', mx.id, 'name', mx.name, { type: 'text' })}</div>${delBtn('mixes', mx.id)}</div>
  <table><tr><th>Plan</th><th class="r">Share</th><th></th></tr>${D.plans.map(p => `<tr><td>${esc(p.name)}</td><td style="width:130px">${lk('mix_shares', 'mix_id:' + mx.id, 'plan_id:' + p.id, 0, (shares.find(s => s.plan_id === p.id) || {}).share || 0, 'share')}</td><td class="mut">${p.category === 'server' ? 'servers per 100 endpoints' : '% of endpoints'}</td></tr>`).join('')}
  <tr class="tot"><td>Managed plans total</td><td class="num ${Math.abs(managedTotal - 100) > 0.01 ? 'warn' : 'good'}">${cnt(managedTotal)}%</td><td class="mut">${Math.abs(managedTotal - 100) > 0.01 ? 'should add up to 100' : ''}</td></tr></table></div>
  <div class="grid"><div class="kpi"><div class="l">Margin per endpoint (blended)</div><div class="v">${money(mb.marginPerEp)}</div></div><div class="kpi"><div class="l">Endpoints to break even</div><div class="v">${cnt(mb.epsPlain)}</div><div class="n">${cnt(mb.epsAfterTax)} after the set-aside</div></div></div>
  <div class="row"><div class="tabs" style="margin:0">${S.horizons.map(h => `<button class="${h === mixH ? 'on' : ''}" data-mh="${h}">${h} year${h > 1 ? 's' : ''}</button>`).join('')}</div><label><input type="checkbox" id="projAdd" ${projAdd ? 'checked' : ''}> include add-ons</label><button class="btn" data-csv="mx" data-name="mixed-projection.csv">Download CSV</button></div>
  <div class="card scroll">${projTable(rows)}</div>`;
}

function vSettings() {
  return `<h2>Settings</h2><p class="sub">Assumptions that apply to the whole model.</p>
  <div class="card"><table>
  <tr><td>Sales tax markup added to prices</td><td style="width:140px">${si('tax_markup', setting('tax_markup'), { num: 1 })}</td><td class="mut">0.06 = 6%. Set to 0 to treat the price as final.</td></tr>
  <tr><td>Tax set-aside on profit</td><td>${si('tax_setaside', setting('tax_setaside'), { num: 1 })}</td><td class="mut">0.30 = 30%</td></tr>
  <tr><td>Payroll burden multiplier</td><td>${si('burden', setting('burden'), { num: 1 })}</td><td class="mut">1.4 = salary plus 40% for taxes and benefits</td></tr>
  <tr><td>Endpoint counts for projections</td><td>${si('endpoint_steps', setting('endpoint_steps'))}</td><td class="mut">Comma separated, e.g. 30,50,75,100,125,150</td></tr>
  <tr><td>Projection horizons (years)</td><td>${si('horizons', setting('horizons'))}</td><td class="mut">Comma separated, e.g. 1,3,5,10. Endpoints are multiplied by this.</td></tr></table></div>
  <div class="card"><h3>Backup and account</h3><div class="row"><a class="btn" href="/api/export" download>Download all data (JSON)</a><button class="btn" id="logout">Sign out</button></div>
  <div class="row"><input type="password" id="pw1" placeholder="Current password" style="max-width:240px" autocomplete="current-password"><input type="password" id="pw2" placeholder="New password (12+ characters)" style="max-width:260px" autocomplete="new-password"><button class="btn" id="pwgo">Change password</button><span id="pwm" class="mut"></span></div></div>`;
}

// ---------- render ----------
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  const v = { dashboard: vDashboard, plans: vPlans, tools: vTools, costs: vCosts, breakeven: vBreakeven, projections: vProjections, mixes: vMixes, settings: vSettings }[view];
  const y = window.scrollY;
  $('#main').innerHTML = v();
  $('#nav').innerHTML = VIEWS.map(([k, l]) => `<button class="${k === view ? 'on' : ''}" data-view="${k}">${l}</button>`).join('');
  if (view === 'dashboard') afterDashboard();
  window.scrollTo(0, y);
  if (focusKey) { const el = document.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`); if (el) el.focus(); focusKey = null; }
}

// ---------- events ----------
const parse = s => { const [k, v] = s.split(':'); return [k, +v]; };
document.addEventListener('change', async e => {
  const el = e.target;
  setTimeout(() => { const a = document.activeElement; if (a && a.dataset && a.dataset.fk) focusKey = a.dataset.fk; }, 0);
  try {
    if (el.id === 'projAdd') { projAdd = el.checked; render(); return; }
    if (el.dataset.t) {
      const v = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.type === 'number' ? (parseFloat(el.value) || 0) : el.value;
      await api('PATCH', `/api/${el.dataset.t}/${el.dataset.id}`, { [el.dataset.f]: v });
    } else if (el.dataset.s) {
      await api('PUT', `/api/settings/${el.dataset.s}`, { value: el.value });
    } else if (el.dataset.lk) {
      const [ak, av] = parse(el.dataset.a), [bk, bv] = parse(el.dataset.b);
      const body = { [ak]: av, [bk]: bv };
      if (el.type === 'checkbox') { if (!el.checked) body.remove = true; else if (el.dataset.lk === 'plan_tools') body.qty = 1; }
      else body[el.dataset.v] = parseFloat(el.value) || 0;
      await api('POST', `/api/link/${el.dataset.lk}`, body);
    } else return;
    await load(); setTimeout(render, 10);
  } catch (err) { console.error(err); }
});
let armed = null;
document.addEventListener('click', async e => {
  const b = e.target.closest('button, a'); if (!b) return;
  if (b.dataset.view) { view = b.dataset.view; render(); window.scrollTo(0, 0); return; }
  if (b.dataset.pick) { await api('PUT', '/api/settings/active_scenario', { value: b.dataset.pick }); await load(); render(); return; }
  if (b.dataset.pickmix) { await api('PUT', '/api/settings/active_mix', { value: b.dataset.pickmix }); await load(); render(); return; }
  if (b.dataset.h) { projH = +b.dataset.h; render(); return; }
  if (b.dataset.mh) { mixH = +b.dataset.mh; render(); return; }
  if (b.dataset.csv) { const c = csvStore[b.dataset.csv]; if (c) downloadCsv(b.dataset.name, c[0], c[1]); return; }
  if (b.dataset.add) {
    const r = await api('POST', `/api/${b.dataset.add}`, JSON.parse(b.dataset.def));
    if (b.dataset.add === 'scenarios') await api('PUT', '/api/settings/active_scenario', { value: r.id });
    if (b.dataset.add === 'mixes') await api('PUT', '/api/settings/active_mix', { value: r.id });
    await load(); render(); return;
  }
  if (b.dataset.del) {
    if (armed !== b.dataset.del) { armed = b.dataset.del; b.textContent = 'Confirm?'; b.classList.add('arm'); setTimeout(() => { if (armed === b.dataset.del) { armed = null; if (b.isConnected) { b.textContent = 'Delete'; b.classList.remove('arm'); } } }, 4000); return; }
    armed = null; const [t, id] = b.dataset.del.split(':'); await api('DELETE', `/api/${t}/${id}`); await load(); render(); return;
  }
  if (b.id === 'logout') { await api('POST', '/api/auth/logout'); location.href = '/login.html'; }
  if (b.id === 'pwgo') {
    const r = await fetch('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current: $('#pw1').value, next: $('#pw2').value }) });
    const j = await r.json(); $('#pwm').textContent = r.ok ? 'Password changed' : (j.error || 'Failed'); if (r.ok) { $('#pw1').value = ''; $('#pw2').value = ''; }
  }
});
(async () => { await load(); render(); })();
