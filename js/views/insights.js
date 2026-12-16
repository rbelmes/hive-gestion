/* Hive Gestión · Recomendaciones: deterministic business rules (no AI, no external APIs).
   Thresholds live in IZ.RULES (views/common.js). Each rule returns alerts with a suggested action. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;
  const R = () => IZ.RULES;

  function build() {
    const asOf = IZ.ctx.asOf;
    const out = [];
    const prods = IZ.productsFull().filter((p) => p.active);
    /* 1. Out of stock with demand */
    const outD = prods.filter((p) => p.status === 'out' && p.qty90 > 0).sort((a, b) => b.net90 - a.net90);
    if (outD.length) {
      const lost = outD.reduce((a, p) => a + (p.net90 / 90) * p.lead, 0);
      out.push({ level: 'bad', icon: 'x', area: 'stock', title: t('r_out_t', { n: outD.length }), text: t('r_out_d', { list: outD.slice(0, 3).map((p) => p.name).join(', '), v: f.eur(lost) }),
        actions: groupBySupplier(outD) });
    }
    /* 2. Below minimum */
    const low = prods.filter((p) => p.status === 'low').sort((a, b) => (a.cover || 0) - (b.cover || 0));
    if (low.length) {
      out.push({ level: 'warn', icon: 'alert', area: 'stock', title: t('r_low_t', { n: low.length }), text: t('r_low_d', { list: low.slice(0, 3).map((p) => p.name + ' (' + p.stock + '/' + p.min_stock + ')').join(', '), s: new Set(low.map((p) => p.supplier_id)).size }),
        actions: groupBySupplier(low) });
    }
    /* 3. Overstock */
    const over = prods.filter((p) => p.status === 'over').sort((a, b) => b.value - a.value);
    if (over.length) {
      const v = over.reduce((a, p) => a + p.value, 0);
      out.push({ level: 'warn', icon: 'stock', area: 'stock', title: t('r_over_t', { n: over.length, v: f.eur(v) }), text: t('r_over_d', { list: over.slice(0, 3).map((p) => p.name + ' (' + f.num(p.cover) + ' ' + t('days') + ')').join(', '), d: R().overstockDays }),
        actions: [{ label: t('seeProducts'), go: () => { location.hash = '#/stock'; } }] });
    }
    /* 4. No movement */
    const dead = prods.filter((p) => p.status === 'dead');
    if (dead.length) {
      out.push({ level: 'warn', icon: 'info', area: 'stock', title: t('r_dead_t', { n: dead.length, d: R().deadDays }), text: t('r_dead_d', { list: dead.slice(0, 3).map((p) => p.name).join(', '), v: f.eur(dead.reduce((a, p) => a + p.value, 0)) }),
        actions: [{ label: t('seeProducts'), go: () => { location.hash = '#/stock'; } }] });
    }
    /* 5. Low margin products that sell */
    const lowM = prods.filter((p) => p.margin < R().lowMarginPct && p.qty90 > 10).sort((a, b) => b.net90 - a.net90);
    if (lowM.length) {
      out.push({ level: 'warn', icon: 'finance', area: 'sales', title: t('r_margin_t', { n: lowM.length, m: f.pct(R().lowMarginPct, 0) }), text: t('r_margin_d', { list: lowM.slice(0, 3).map((p) => p.name + ' (' + f.pct(p.margin, 0) + ')').join(', ') }),
        actions: lowM.slice(0, 2).map((p) => ({ label: t('reviewPrice') + ' ' + p.sku, go: () => IZ.openProductForm(p.id) })) });
    }
    /* 6. Sales trend: last 30 days vs same days last year */
    const a = IZ.q1('SELECT SUM(net) AS v FROM sales WHERE day BETWEEN ? AND ?', [D.add(asOf, -29), asOf]).v || 0;
    const b = IZ.q1('SELECT SUM(net) AS v FROM sales WHERE day BETWEEN ? AND ?', [D.addMonths(D.add(asOf, -29), -12), D.addMonths(asOf, -12)]).v || 0;
    const ch = b ? (a - b) / b : null;
    const byCh = IZ.q(`SELECT channel, SUM(CASE WHEN day >= ? THEN net ELSE 0 END) AS cur, SUM(CASE WHEN day <= ? THEN net ELSE 0 END) AS prev FROM sales
      WHERE (day BETWEEN ? AND ?) OR (day BETWEEN ? AND ?) GROUP BY 1`, [D.add(asOf, -29), D.addMonths(asOf, -12), D.add(asOf, -29), asOf, D.addMonths(D.add(asOf, -29), -12), D.addMonths(asOf, -12)]);
    const chTxt = byCh.map((r) => t('ch_' + r.channel) + ' ' + (r.prev ? (r.cur >= r.prev ? '+' : '') + f.pct((r.cur - r.prev) / r.prev) : '–')).join(' · ');
    if (ch != null && ch <= R().salesDropPct) out.push({ level: 'bad', icon: 'down', area: 'sales', title: t('r_drop_t', { p: f.pct(-ch) }), text: t('r_drop_d', { c: chTxt }), actions: [{ label: t('seeSales'), go: () => { location.hash = '#/sales'; } }] });
    else if (ch != null && ch >= R().salesGrowPct) out.push({ level: 'good', icon: 'up', area: 'sales', title: t('r_grow_t', { p: f.pct(ch) }), text: t('r_grow_d', { c: chTxt }), actions: [] });
    /* 7. Suppliers with poor punctuality (last 12 months, ≥ 5 deliveries) */
    const sups = IZ.supplierStats(D.add(asOf, -364), asOf).filter((s) => s.received >= 5 && s.onTime < R().onTimeMin).sort((x, y) => x.onTime - y.onTime);
    if (sups.length) {
      out.push({ level: 'warn', icon: 'truck', area: 'suppliers', title: t('r_late_t', { n: sups.length }), text: t('r_late_d', { list: sups.slice(0, 3).map((s) => s.name + ' (' + f.pct(s.onTime, 0) + ')').join(', '), m: f.pct(R().onTimeMin, 0) }),
        actions: sups.slice(0, 2).map((s) => ({ label: t('seeSupplier') + ' ' + IZ.shortName(s.name), go: () => IZ.openSupplier(s.id) })) });
    }
    /* 8. Overdue purchase orders */
    const od = IZ.q("SELECT po.id, su.name, po.expected_on FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id WHERE po.status = 'pending' AND po.expected_on < ? ORDER BY po.expected_on", [asOf]);
    if (od.length) out.push({ level: 'bad', icon: 'truck', area: 'suppliers', title: t('r_overdue_t', { n: od.length }), text: t('r_overdue_d', { list: od.slice(0, 3).map((x) => 'PO-' + x.id + ' ' + x.name).join(', ') }), actions: od.slice(0, 2).map((x) => ({ label: t('seeOrder') + ' PO-' + x.id, go: () => IZ.openPO(x.id) })) });
    /* 9. Campaign channels: poor and great return (last 180 days) */
    const camps = IZ.campaignStats(D.add(asOf, -179), asOf).filter((c) => c.spend > 100 && !c.active);
    const chs = {};
    camps.forEach((c) => { const x = chs[c.channel] = chs[c.channel] || { s: 0, r: 0 }; x.s += c.spend; x.r += c.revenue; });
    const poor = Object.entries(chs).filter(([, v]) => v.r / v.s < R().roasLow);
    const great = Object.entries(chs).filter(([, v]) => v.r / v.s >= R().roasHigh);
    if (poor.length) out.push({ level: 'warn', icon: 'marketing', area: 'marketing', title: t('r_roasLow_t', { n: poor.length }), text: t('r_roasLow_d', { list: poor.map(([k, v]) => t('mk_' + k) + ' ×' + f.num(v.r / v.s, 1) + ' (' + f.eur(v.s) + ')').join(', '), a: R().roasLow }), actions: [{ label: t('seeCampaigns'), go: () => { location.hash = '#/marketing'; } }] });
    if (great.length) out.push({ level: 'good', icon: 'marketing', area: 'marketing', title: t('r_roasHigh_t'), text: t('r_roasHigh_d', { list: great.map(([k, v]) => t('mk_' + k) + ' ×' + f.num(v.r / v.s, 1)).join(', ') }), actions: [{ label: t('seeCampaigns'), go: () => { location.hash = '#/marketing'; } }] });
    /* 10. Customers at risk */
    const rfm = IZ.rfm();
    const risk = rfm.filter((r) => r.seg === 'at_risk');
    if (risk.length) {
      const v = risk.reduce((x, r) => x + r.money, 0);
      const nl = IZ.val("SELECT COUNT(*) FROM customers WHERE newsletter = 1 AND id IN (" + risk.map((r) => r.id).slice(0, 5000).join(',') + ')');
      out.push({ level: 'warn', icon: 'customers', area: 'customers', title: t('r_risk_t', { n: f.num(risk.length) }), text: t('r_risk_d', { v: f.eur(v), nl: f.num(nl) }), actions: [{ label: t('seeCustomers'), go: () => { location.hash = '#/customers'; } }] });
    }
    /* 11. Expenses spike: last closed month vs average of the previous 6 */
    const lastClosed = D.add(D.monthStart(asOf), -1).slice(0, 7);
    const em = IZ.q("SELECT substr(day,1,7) AS k, SUM(net) AS v FROM expenses WHERE category NOT IN ('payroll','social_security') AND day >= ? AND substr(day,1,7) <= ? GROUP BY 1 ORDER BY 1", [D.addMonths(lastClosed + '-01', -6), lastClosed]);
    if (em.length >= 4) {
      const lastV = em[em.length - 1].v, avg = em.slice(0, -1).reduce((x, r) => x + r.v, 0) / (em.length - 1);
      if (lastV > avg * (1 + R().expenseSpikePct)) {
        const cats = IZ.q("SELECT category, SUM(net) AS v FROM expenses WHERE substr(day,1,7) = ? AND category NOT IN ('payroll','social_security') GROUP BY 1 ORDER BY v DESC LIMIT 2", [lastClosed]);
        out.push({ level: 'warn', icon: 'finance', area: 'finance', title: t('r_exp_t', { p: f.pct(lastV / avg - 1, 0), m: f.month(lastClosed) }), text: t('r_exp_d', { list: cats.map((c) => t('ex_' + c.category) + ' ' + f.eur(c.v)).join(', ') }), actions: [{ label: t('seeFinance'), go: () => { location.hash = '#/finance'; } }] });
      }
    }
    /* 12. Saturday staffing */
    const sat = IZ.q1(`SELECT SUM(CASE WHEN strftime('%w', day) = '6' THEN 1 ELSE 0 END) * 1.0 / COUNT(DISTINCT CASE WHEN strftime('%w', day) = '6' THEN day END) AS sat,
      SUM(CASE WHEN strftime('%w', day) != '6' THEN 1 ELSE 0 END) * 1.0 / COUNT(DISTINCT CASE WHEN strftime('%w', day) != '6' THEN day END) AS wk FROM sales WHERE channel = 'store' AND day >= ?`, [D.add(asOf, -89)]);
    if (sat.sat && sat.wk && sat.sat / sat.wk > 1.3) out.push({ level: 'info', icon: 'team', area: 'team', title: t('r_sat_t', { p: f.pct(sat.sat / sat.wk - 1, 0) }), text: t('r_sat_d', { a: f.num(sat.sat), b: f.num(sat.wk) }), actions: [{ label: t('seeTeam'), go: () => { location.hash = '#/team'; } }] });
    /* 13. Online share growth */
    const os = IZ.q1(`SELECT SUM(CASE WHEN channel='online' AND day >= ? THEN net ELSE 0 END) / SUM(CASE WHEN day >= ? THEN net ELSE 0 END) AS cur,
      SUM(CASE WHEN channel='online' AND day < ? THEN net ELSE 0 END) / NULLIF(SUM(CASE WHEN day < ? THEN net ELSE 0 END), 0) AS prev FROM sales WHERE day >= ?`, [D.add(asOf, -364), D.add(asOf, -364), D.add(asOf, -364), D.add(asOf, -364), D.add(asOf, -729)]);
    if (os.cur && os.prev && os.cur - os.prev > 0.03) out.push({ level: 'info', icon: 'sales', area: 'sales', title: t('r_online_t', { a: f.pct(os.cur, 0), b: f.pct(os.prev, 0) }), text: t('r_online_d'), actions: [{ label: t('seeSales'), go: () => { location.hash = '#/sales'; } }] });
    const order = { bad: 0, warn: 1, info: 2, good: 3 };
    return out.sort((x, y) => order[x.level] - order[y.level]);
  }
  function groupBySupplier(list) {
    const by = {};
    list.forEach((p) => { (by[p.supplier_id] = by[p.supplier_id] || { name: p.supplier, items: [] }).items.push({ id: p.id, qty: Math.max(p.reorder_qty, p.min_stock - p.stock) }); });
    return Object.entries(by).sort((a, b) => b[1].items.length - a[1].items.length).slice(0, 2)
      .map(([sid, v]) => ({ label: t('orderTo', { s: IZ.shortName(v.name), n: v.items.length }), primary: true, go: () => IZ.openPOForm(Number(sid), v.items) }));
  }

  /* Traffic-light KPIs */
  function lights() {
    const asOf = IZ.ctx.asOf;
    const L = [];
    const a = IZ.agg(D.add(asOf, -29), asOf), b = IZ.agg(D.addMonths(D.add(asOf, -29), -12), D.addMonths(asOf, -12));
    const d = IZ.f.delta(a.net, b.net);
    L.push({ k: t('l_sales30'), v: d == null ? '–' : (d > 0 ? '+' : '') + f.pct(d), lvl: d == null ? 'none' : d >= 0.02 ? 'good' : d >= R().salesDropPct ? 'warn' : 'bad', s: t('l_sales30_s') });
    const pl = IZ.pnl(D.add(asOf, -364), asOf);
    const gm = pl.net ? pl.gross / pl.net : null;
    L.push({ k: t('l_gm'), v: f.pct(gm), lvl: gm >= 0.42 ? 'good' : gm >= 0.38 ? 'warn' : 'bad', s: t('l_gm_s') });
    const eb = pl.net ? pl.ebitda / pl.net : null;
    L.push({ k: t('l_ebitda'), v: f.pct(eb), lvl: eb >= 0.06 ? 'good' : eb >= 0.02 ? 'warn' : 'bad', s: t('l_ebitda_s') });
    const prods = IZ.productsFull().filter((p) => p.active);
    const outPct = prods.filter((p) => p.status === 'out' || p.status === 'low').length / (prods.length || 1);
    L.push({ k: t('l_stockOut'), v: f.pct(outPct), lvl: outPct <= 0.05 ? 'good' : outPct <= 0.1 ? 'warn' : 'bad', s: t('l_stockOut_s') });
    const imm = prods.filter((p) => p.status === 'over' || p.status === 'dead').reduce((x, p) => x + p.value, 0) / (prods.reduce((x, p) => x + p.value, 0) || 1);
    L.push({ k: t('l_immobile'), v: f.pct(imm), lvl: imm <= 0.15 ? 'good' : imm <= 0.3 ? 'warn' : 'bad', s: t('l_immobile_s', { d: R().overstockDays }) });
    const st = IZ.supplierStats(D.add(asOf, -89), asOf);
    const rec = st.reduce((x, s) => x + s.received, 0), ot = st.reduce((x, s) => x + s.on_time, 0);
    const otr = rec ? ot / rec : null;
    L.push({ k: t('l_onTime'), v: f.pct(otr, 0), lvl: otr == null ? 'none' : otr >= 0.88 ? 'good' : otr >= 0.8 ? 'warn' : 'bad', s: t('l_onTime_s') });
    const camps = IZ.campaignStats(D.add(asOf, -89), asOf);
    const sp = camps.reduce((x, c) => x + c.spend, 0), rv = camps.reduce((x, c) => x + c.revenue, 0);
    const roas = sp ? rv / sp : null;
    L.push({ k: t('l_roas'), v: roas == null ? '–' : '×' + f.num(roas, 1), lvl: roas == null ? 'none' : roas >= 4 ? 'good' : roas >= R().roasLow ? 'warn' : 'bad', s: t('l_roas_s') });
    const staff = pl.net ? (pl.ex.payroll + pl.ex.social_security) / pl.net : null;
    L.push({ k: t('l_staff'), v: f.pct(staff), lvl: staff <= 0.26 ? 'good' : staff <= R().staffCostMax ? 'warn' : 'bad', s: t('l_staff_s') });
    return L;
  }

  const ICON_LVL = { good: 'check', warn: 'alert', bad: 'x', none: 'info' };
  IZ.insights = {
    list: () => IZ.memo('insights', build),
    count() { return IZ.memo('insights', build).filter((a) => a.level === 'bad' || a.level === 'warn').length; },
    alertNode(a) {
      return el('div', { class: 'alert ' + a.level }, [
        el('div', { class: 'ic' }, IZ.icon(a.icon)),
        el('div', null, [el('h4', { text: a.title }), el('p', { text: a.text }), el('div', { class: 'small muted', style: { marginTop: '4px' } }, [IZ.pill(a.level === 'bad' ? 'bad' : a.level === 'warn' ? 'warn' : a.level === 'good' ? 'good' : 'info', t('lvl_' + a.level)), ' ', t('area_' + a.area)])]),
        el('div', { class: 'act' }, (a.actions || []).map((x) => IZ.btn(x.label, { sm: true, kind: x.primary ? 'primary' : '', onclick: x.go })))
      ]);
    }
  };

  IZ.views.insights = {
    filters: false,
    sub: () => t('insightsSub', { d: f.date(IZ.ctx.asOf) }),
    render(box) {
      const L = lights();
      box.appendChild(IZ.card(t('healthCheck'), t('healthCheckSub'), el('div', { class: 'lights' }, L.map((x) => el('div', { class: 'light ' + x.lvl }, [
        el('div', { class: 't' }, x.k), el('div', { class: 'v', text: x.v }),
        el('div', { class: 's' }, [IZ.pill(x.lvl === 'none' ? 'neutral' : x.lvl === 'bad' ? 'bad' : x.lvl === 'warn' ? 'warn' : 'good', t('lvl_' + x.lvl), ICON_LVL[x.lvl]), ' ', x.s])
      ])))));
      const list = IZ.insights.list();
      const alerts = el('div', { class: 'alerts' });
      if (!list.length) alerts.appendChild(el('div', { class: 'empty', text: t('noAlerts') }));
      list.forEach((a) => alerts.appendChild(IZ.insights.alertNode(a)));
      box.appendChild(IZ.card(t('actions'), t('actionsSub'), alerts));
      box.appendChild(el('p', { class: 'muted small', text: t('rulesNote') }));
    }
  };
})(window);
