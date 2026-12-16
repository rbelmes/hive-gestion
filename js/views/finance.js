/* Hive Gestión · Finanzas: simplified P&L, expenses, quarterly VAT (Spanish form 303 estimate) and break-even. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;
  const OPEX = ['payroll', 'social_security', 'rent', 'shipping', 'marketing', 'packaging', 'utilities', 'software', 'advisory', 'insurance', 'payment_fees', 'maintenance'];
  const FIXED = new Set(['payroll', 'social_security', 'rent', 'utilities', 'software', 'advisory', 'insurance', 'maintenance']);

  IZ.pnl = function (from, to) {
    const s = IZ.q1('SELECT COALESCE(SUM(net),0) AS net, COALESCE(SUM(cost),0) AS cost FROM sales WHERE day BETWEEN ? AND ?', [from, to]);
    const e = IZ.q('SELECT category, SUM(net) AS v FROM expenses WHERE day BETWEEN ? AND ? GROUP BY 1', [from, to]);
    const ex = {}; OPEX.forEach((k) => { ex[k] = 0; }); e.forEach((r) => { ex[r.category] = r.v; });
    const opex = OPEX.reduce((a, k) => a + ex[k], 0);
    const gross = s.net - s.cost;
    return { net: s.net, cogs: s.cost, gross, ex, opex, ebitda: gross - opex };
  };

  IZ.views.finance = {
    channel: false,
    render(box) {
      const p = IZ.period();
      const cur = IZ.pnl(p.from, p.to), prev = IZ.pnl(p.pfrom, p.pto);
      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_netSales'), f.eur(cur.net), { delta: IZ.dlt(cur.net, prev.net, p) }),
        IZ.kpi(t('k_grossMargin'), f.eur(cur.gross), { delta: IZ.dlt(cur.gross, prev.gross, p), sub: f.pct(cur.net ? cur.gross / cur.net : null) + ' ' + t('ofSales') }),
        IZ.kpi(t('k_opex'), f.eur(cur.opex), { delta: IZ.dlt(cur.opex, prev.opex, p), goodUp: false }),
        IZ.kpi('EBITDA', f.eur(cur.ebitda), { delta: IZ.dlt(cur.ebitda, prev.ebitda, p), sub: f.pct(cur.net ? cur.ebitda / cur.net : null) + ' ' + t('ofSales') }),
        IZ.kpi(t('k_breakEven'), '', {})
      ]));
      /* Break-even: monthly fixed costs / gross margin rate */
      const months12 = IZ.pnl(D.add(IZ.ctx.asOf, -364), IZ.ctx.asOf);
      const fixedM = OPEX.filter((k) => FIXED.has(k)).reduce((a, k) => a + months12.ex[k], 0) / 12;
      const varRate = (months12.cogs + OPEX.filter((k) => !FIXED.has(k)).reduce((a, k) => a + months12.ex[k], 0)) / (months12.net || 1);
      const be = fixedM / (1 - varRate);
      const avgM = months12.net / 12;
      const beTile = box.querySelector('.kpis').lastChild;
      beTile.replaceWith(IZ.kpi(t('k_breakEven'), f.eur(be), { sub: t('breakEvenSub', { a: f.eur(avgM), p: f.pct(avgM / be - 1, 0) }), title: t('breakEvenTitle') }));

      /* Monthly P&L chart */
      const months = IZ.buckets(p.from, p.to, 'month');
      const sm = {}, em = {};
      IZ.q('SELECT substr(day,1,7) AS k, SUM(net) AS net, SUM(cost) AS cost FROM sales WHERE day BETWEEN ? AND ? GROUP BY 1', [p.from, p.to]).forEach((r) => { sm[r.k] = r; });
      IZ.q('SELECT substr(day,1,7) AS k, SUM(net) AS v FROM expenses WHERE day BETWEEN ? AND ? GROUP BY 1', [p.from, p.to]).forEach((r) => { em[r.k] = r.v; });
      const mNode = IZ.charts.node('tall');
      const eNode = IZ.charts.node();
      const exRows = OPEX.map((k) => [k, cur.ex[k]]).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]);
      box.appendChild(el('div', { class: 'grid g-2-1' }, [
        IZ.card(t('monthlyResult'), t('monthlyResultSub'), mNode),
        IZ.card(t('expensesByCategory'), t('netOfVat'), eNode)
      ]));

      /* P&L table */
      const line = (label, a, b, opts) => ({ label, a, b, var: p.hasPrev && b ? (Math.abs(a) - Math.abs(b)) / Math.abs(b) * (a < 0 && !(opts && opts.cost) ? -1 : 1) : null, pct: cur.net ? a / cur.net : null, strong: opts && opts.strong, cost: opts && opts.cost });
      const rows = [
        line(t('pl_sales'), cur.net, prev.net, { strong: true }), line(t('pl_cogs'), -cur.cogs, -prev.cogs, { cost: true }), line(t('pl_gross'), cur.gross, prev.gross, { strong: true })
      ].concat(OPEX.map((k) => line(t('ex_' + k), -cur.ex[k], -prev.ex[k], { cost: true }))).concat([line('EBITDA', cur.ebitda, prev.ebitda, { strong: true })]);
      const tb = el('tbody');
      rows.forEach((r) => tb.appendChild(el('tr', { style: r.strong ? { fontWeight: '800', background: '#faf8f3' } : null }, [
        el('td', { text: r.label }), el('td', { class: 'num', text: f.eur(r.a) }), el('td', { class: 'num', text: f.pct(r.pct) }),
        el('td', { class: 'num', text: p.hasPrev ? f.eur(r.b) : '–' }),
        el('td', { class: 'num' }, r.var == null ? '–' : el('span', { class: 'delta ' + (Math.abs(r.var) < 0.005 ? 'flat' : ((r.var > 0) !== !!r.cost ? 'up' : 'down')), text: (r.var > 0 ? '+' : '') + f.pct(r.var) }))
      ])));
      const pl = el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [el('thead', null, el('tr', null, [
        el('th', { text: t('concept') }), el('th', { class: 'num', text: t('thisPeriod') }), el('th', { class: 'num', text: t('ofSalesPct') }), el('th', { class: 'num', text: t('lastYear') }), el('th', { class: 'num', text: t('variation') })
      ])), tb]));

      /* Quarterly VAT */
      const qs = [];
      const asOfQ = Math.floor((Number(IZ.ctx.asOf.slice(5, 7)) - 1) / 3);
      let y = Number(IZ.ctx.asOf.slice(0, 4)), q = asOfQ;
      for (let i = 0; i < 6; i++) {
        const from = y + '-' + String(q * 3 + 1).padStart(2, '0') + '-01', to = D.add(D.addMonths(from, 3), -1);
        if (from < IZ.ctx.start) break;
        const out = IZ.val('SELECT COALESCE(SUM(vat),0) FROM sales WHERE day BETWEEN ? AND ?', [from, to]);
        const inP = IZ.val("SELECT COALESCE(SUM(vat),0) FROM purchase_orders WHERE status = 'received' AND received_on BETWEEN ? AND ?", [from, to]);
        const inE = IZ.val('SELECT COALESCE(SUM(vat),0) FROM expenses WHERE day BETWEEN ? AND ?', [from, to]);
        qs.push({ q: (q + 1) + 'T ' + y, out, inp: inP + inE, res: out - inP - inE, open: to > IZ.ctx.asOf });
        q--; if (q < 0) { q = 3; y--; }
      }
      const vat = IZ.table({ rows: qs, paginate: false, columns: [
        { key: 'q', label: t('quarter'), sort: false, fmt: (v, r) => el('span', null, [IZ.lang === 'en' ? v.replace('T', 'Q').replace(/^(\d)Q/, 'Q$1') : v, r.open ? ' ' : null, r.open ? IZ.pill('info', t('inProgress')) : null]) },
        { key: 'out', label: t('vatOutput'), num: true, sort: false, fmt: (v) => f.eur(v) }, { key: 'inp', label: t('vatInput'), num: true, sort: false, fmt: (v) => f.eur(v) },
        { key: 'res', label: t('vatResult'), num: true, sort: false, fmt: (v) => f.eur(v) }
      ] });
      box.appendChild(el('div', { class: 'grid g-2-1' }, [
        IZ.card(t('pnl'), t('pnlSub'), pl),
        IZ.card(t('vatQuarterly'), t('vatQuarterlySub'), el('div', null, [vat, el('p', { class: 'muted small', text: t('vatNote') })]))
      ]));

      IZ.charts.bar(mNode, { x: months.map((k) => f.month(k)), series: [
        { name: t('pl_sales'), data: months.map((k) => (sm[k] ? sm[k].net : 0)), color: IZ.charts.PAL[0] },
        { name: t('pl_gross'), data: months.map((k) => (sm[k] ? sm[k].net - sm[k].cost : 0)), color: IZ.charts.PAL[1] },
        { name: 'EBITDA', data: months.map((k) => (sm[k] ? sm[k].net - sm[k].cost - (em[k] || 0) : 0)), color: IZ.charts.PAL[2] }
      ] });
      IZ.charts.hbar(eNode, { labels: exRows.map((r) => t('ex_' + r[0])), values: exRows.map((r) => r[1]), fmt: f.eur, labelFmt: (v) => f.pct(v / (cur.opex || 1), 0), extra: exRows.map((r) => f.pct(r[1] / (cur.net || 1)) + ' ' + t('ofSales')), color: IZ.charts.PAL[2], right: 50 });
    }
  };
})(window);
