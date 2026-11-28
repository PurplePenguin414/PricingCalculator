// Pure calculation functions. Everything the app shows is computed here from the stored data.
const Calc = (function () {
  const num = v => (isFinite(+v) ? +v : 0);
  const list = s => String(s || '').split(',').map(x => num(x.trim())).filter(x => x > 0);

  function settings(D) {
    const s = D.settings || {};
    return {
      markup: num(s.tax_markup), setaside: num(s.tax_setaside), burden: num(s.burden) || 1,
      steps: list(s.endpoint_steps || '30,50,75,100,125,150'), horizons: list(s.horizons || '1,3,5,10')
    };
  }

  // Per-unit economics for one plan (a unit is an endpoint, a user, or a server).
  function planEcon(D, p) {
    const S = settings(D);
    const tools = D.plan_tools.filter(x => x.plan_id === p.id).map(x => {
      const t = D.tools.find(t => t.id === x.tool_id);
      return t ? { tool: t, qty: x.qty, cost: t.cost * x.qty } : null;
    }).filter(Boolean);
    const eppu = num(p.endpoints_per_unit) || 1;
    const toolCost = tools.reduce((s, x) => s + x.cost, 0) * eppu;
    const extras = D.plan_costs.filter(c => c.plan_id === p.id);
    const extraCost = extras.reduce((s, c) => s + num(c.amount), 0);
    const cost = toolCost + extraCost;
    const billed = p.price * (1 + S.markup);
    const margin = billed - cost;
    return { toolCost, extraCost, cost, billed, margin, marginPct: billed ? margin / billed : 0, eppu };
  }

  // Operating costs for a scenario.
  function scenarioOps(D, sc) {
    const S = settings(D);
    const ids = new Set(D.scenario_items.filter(x => x.scenario_id === sc.id).map(x => x.item_id));
    const items = D.cost_items.filter(i => ids.has(i.id));
    const monthly = items.filter(i => i.kind === 'monthly').reduce((s, i) => s + i.amount, 0);
    const annual = items.filter(i => i.kind === 'annual').reduce((s, i) => s + i.amount, 0);
    const startup = items.filter(i => i.kind === 'startup').reduce((s, i) => s + i.amount, 0);
    let payroll = 0, headcount = 0;
    if (sc.use_payroll) {
      D.scenario_roles.filter(r => r.scenario_id === sc.id).forEach(r => {
        const role = D.roles.find(x => x.id === r.role_id);
        if (role) { payroll += role.salary * r.headcount * S.burden; headcount += r.headcount; }
      });
    }
    const perMonth = monthly + annual / 12 + payroll / 12;
    const perYear = perMonth * 12;
    const grossNeeded = perYear / (1 - S.setaside);
    return {
      monthly, annual, startup, payroll, headcount, perMonth, perYear,
      grossNeededYear: grossNeeded, grossNeededMonth: grossNeeded / 12,
      minPerEp: sc.target_endpoints ? grossNeeded / 12 / sc.target_endpoints : 0
    };
  }

  // Breakeven for one plan under one scenario.
  function breakeven(D, p, ops) {
    const e = planEcon(D, p);
    if (e.margin <= 0) return { ...e, unitsPlain: Infinity, unitsAfterTax: Infinity, epsAfterTax: Infinity, epsPlain: Infinity };
    const unitsPlain = Math.ceil(ops.perMonth / e.margin - 1e-9);
    const unitsAfterTax = Math.ceil(ops.grossNeededMonth / e.margin - 1e-9);
    return { ...e, unitsPlain, unitsAfterTax, epsPlain: unitsPlain * e.eppu, epsAfterTax: unitsAfterTax * e.eppu };
  }

  // One projection row. units = number of billing units sold (already converted from endpoints).
  function row(D, ops, billed, costPerUnit, units, addonMonthly) {
    const S = settings(D);
    const rev = billed * units + (addonMonthly ? addonMonthly.rev : 0);
    const toolCost = costPerUnit * units + (addonMonthly ? addonMonthly.cost : 0);
    const gp = rev - toolCost - ops.perMonth;
    const yearly = gp * 12;
    const tax = Math.max(0, yearly) * S.setaside;
    return { rev, toolCost, ops: ops.perMonth, gp, yearly, tax, remaining: yearly - tax, pct: rev ? gp / rev : 0 };
  }

  // Add-on revenue and cost per month for a given endpoint count.
  function addons(D, endpoints) {
    const S = settings(D);
    let rev = 0, cost = 0;
    D.tools.filter(t => t.addon && t.attach_pct > 0).forEach(t => {
      const n = endpoints * (t.attach_pct / 100) * t.qty;
      rev += t.retail * (1 + S.markup) * n; cost += t.cost * n;
    });
    return { rev, cost };
  }

  // Projection for a single plan: rows for each endpoint step x horizon multiplier.
  function planProjection(D, p, ops, horizon, withAddons) {
    const S = settings(D), e = planEcon(D, p);
    return S.steps.map(step => {
      const endpoints = step * horizon;
      const units = endpoints / e.eppu;
      const r = row(D, ops, e.billed, e.cost, units, withAddons ? addons(D, endpoints) : null);
      return { endpoints, units, ...r };
    });
  }

  // Mixed-plan projection: share = % of endpoints for managed plans; for server plans, servers per 100 endpoints.
  function mixProjection(D, mix, ops, horizon, withAddons) {
    const S = settings(D);
    const shares = D.mix_shares.filter(m => m.mix_id === mix.id);
    return S.steps.map(step => {
      const endpoints = step * horizon;
      let rev = 0, toolCost = 0;
      shares.forEach(sh => {
        const p = D.plans.find(p => p.id === sh.plan_id);
        if (!p || !sh.share) return;
        const e = planEcon(D, p);
        const units = p.category === 'server' ? endpoints * sh.share / 100 : endpoints * (sh.share / 100) / e.eppu;
        rev += e.billed * units; toolCost += e.cost * units;
      });
      if (withAddons) { const a = addons(D, endpoints); rev += a.rev; toolCost += a.cost; }
      const gp = rev - toolCost - ops.perMonth, yearly = gp * 12, tax = Math.max(0, yearly) * S.setaside;
      return { endpoints, rev, toolCost, ops: ops.perMonth, gp, yearly, tax, remaining: yearly - tax, pct: rev ? gp / rev : 0 };
    });
  }

  // Endpoints needed for a mix to cover ops (after the tax set-aside).
  function mixBreakeven(D, mix, ops) {
    const shares = D.mix_shares.filter(m => m.mix_id === mix.id);
    let marginPerEp = 0;
    shares.forEach(sh => {
      const p = D.plans.find(p => p.id === sh.plan_id);
      if (!p || !sh.share) return;
      const e = planEcon(D, p);
      marginPerEp += p.category === 'server' ? e.margin * sh.share / 100 : e.margin * (sh.share / 100) / e.eppu;
    });
    return { marginPerEp, epsAfterTax: marginPerEp > 0 ? Math.ceil(ops.grossNeededMonth / marginPerEp) : Infinity, epsPlain: marginPerEp > 0 ? Math.ceil(ops.perMonth / marginPerEp) : Infinity };
  }

  return { num, list, settings, planEcon, scenarioOps, breakeven, planProjection, mixProjection, mixBreakeven, addons };
})();
if (typeof module !== 'undefined') module.exports = Calc;
