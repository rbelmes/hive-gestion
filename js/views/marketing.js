/* Hive Gestión · Marketing: campaign return, channels and web traffic. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f;

  IZ.campaignStats = function (from, to) {
    const nm = IZ.nm();
    return IZ.q(`SELECT ca.id, ca.${nm} AS name, ca.channel, ca.target, ca.start_date, ca.end_date, ca.budget, ca.spend, ca.impressions, ca.clicks, ca.promo_code, ca.discount_pct,
        COUNT(s.id) AS orders, COALESCE(SUM(s.total), 0) AS revenue, COALESCE(SUM(s.net), 0) AS net, COALESCE(SUM(s.net - s.cost), 0) AS margin
      FROM campaigns ca LEFT JOIN sales s ON s.campaign_id = ca.id
      WHERE ca.start_date BETWEEN ? AND ? GROUP BY ca.id ORDER BY ca.start_date DESC`, [from, to])
      .map((r) => Object.assign(r, { roas: r.spend ? r.revenue / r.spend : null, ctr: r.impressions ? r.clicks / r.impressions : null, cpa: r.orders ? r.spend / r.orders : null, active: r.end_date >= IZ.ctx.asOf }));
  };
  IZ.roasPill = (v) => (v == null ? '–' : IZ.pill(v >= IZ.RULES.roasHigh ? 'good' : v >= IZ.RULES.roasLow ? 'warn' : 'bad', '×' + f.num(v, 1)));

  IZ.views.marketing = {
    channel: false,
    render(box) {
      const p = IZ.period();
      const camps = IZ.campaignStats(p.from, p.to), prevC = IZ.campaignStats(p.pfrom, p.pto);
      const sum = (a, k) => a.reduce((x, r) => x + (r[k] || 0), 0);
      const spend = sum(camps, 'spend'), rev = sum(camps, 'revenue'), orders = sum(camps, 'orders');
      const spendP = sum(prevC, 'spend'), revP = sum(prevC, 'revenue');
      const sess = IZ.val('SELECT SUM(sessions) FROM web_traffic WHERE day BETWEEN ? AND ?', [p.from, p.to]);
      const sessP = IZ.val('SELECT SUM(sessions) FROM web_traffic WHERE day BETWEEN ? AND ?', [p.pfrom, p.pto]);
      const onl = IZ.val("SELECT COUNT(*) FROM sales WHERE channel = 'online' AND day BETWEEN ? AND ?", [p.from, p.to]);
      const onlP = IZ.val("SELECT COUNT(*) FROM sales WHERE channel = 'online' AND day BETWEEN ? AND ?", [p.pfrom, p.pto]);
      const conv = sess ? onl / sess : null, convP = sessP ? onlP / sessP : null;

      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_mktSpend'), f.eur(spend), { delta: IZ.dlt(spend, spendP, p), goodUp: false, sub: t('campaignsN', { n: camps.length }) }),
        IZ.kpi(t('k_attributed'), f.eur(rev), { delta: IZ.dlt(rev, revP, p), sub: t('vatIncl') }),
        IZ.kpi(t('k_roas'), spend ? '×' + f.num(rev / spend, 2) : '–', { delta: IZ.dlt(rev / (spend || 1), revP / (spendP || 1), p), title: t('roasHint'), sub: t('roasSub') }),
        IZ.kpi(t('k_cpa'), f.eur2(orders ? spend / orders : null), { sub: t('ordersN', { n: f.num(orders) }) }),
        IZ.kpi(t('k_sessions'), f.num(sess), { delta: IZ.dlt(sess, sessP, p) }),
        IZ.kpi(t('k_conversion'), f.pct(conv, 2), { delta: conv != null && convP != null && p.hasPrev ? conv - convP : null, deltaLabel: t('ptsVsLY'), sub: t('conversionHint') })
      ]));

      /* Spend vs attributed revenue by month: same unit (€), one axis */
      const months = IZ.buckets(p.from, p.to, 'month');
      const mm = {};
      camps.forEach((c) => { const k = c.start_date.slice(0, 7); mm[k] = mm[k] || { s: 0, r: 0 }; mm[k].s += c.spend; mm[k].r += c.revenue; });
      const mNode = IZ.charts.node();
      /* ROAS by channel */
      const byCh = {};
      camps.forEach((c) => { const x = byCh[c.channel] = byCh[c.channel] || { s: 0, r: 0, n: 0 }; x.s += c.spend; x.r += c.revenue; x.n++; });
      const chRows = Object.entries(byCh).map(([k, v]) => ({ k, roas: v.s ? v.r / v.s : 0, s: v.s, n: v.n })).sort((a, b) => b.roas - a.roas);
      const chNode = IZ.charts.node();
      box.appendChild(el('div', { class: 'grid g2' }, [
        IZ.card(t('spendVsRevenue'), t('spendVsRevenueSub'), mNode),
        IZ.card(t('roasByChannel'), t('roasByChannelSub'), el('div', null, [chNode, el('p', { class: 'muted small', text: t('roasRule', { a: IZ.RULES.roasLow, b: IZ.RULES.roasHigh }) })]))
      ]));

      /* Sessions by source */
      const srcs = ['organic', 'direct', 'paid', 'social', 'email'];
      const g = p.gran === 'day' ? 'day' : p.gran;
      const keys = IZ.buckets(p.from, p.to, g);
      const be = IZ.bucketExpr(g);
      const tr = IZ.q(`SELECT ${be} AS k, source, SUM(sessions) AS v FROM web_traffic WHERE day BETWEEN ? AND ? GROUP BY 1, 2`, [p.from, p.to]);
      const tm = {}; tr.forEach((r) => { (tm[r.source] = tm[r.source] || {})[r.k] = r.v; });
      const tNode = IZ.charts.node('tall');
      box.appendChild(IZ.card(t('trafficBySource'), t('trafficBySourceSub'), tNode));

      box.appendChild(IZ.card(t('campaigns'), t('campaignsSub'), IZ.table({
        rows: camps, search: true, searchKeys: ['name', 'channel', 'promo_code'], pageSize: 12, sort: 'start_date',
        columns: [
          { key: 'name', label: t('campaign'), wrap: true, fmt: (v, r) => el('span', null, [v + ' ', r.active ? IZ.pill('info', t('running')) : null]) },
          { key: 'channel', label: t('channel'), fmt: (v) => t('mk_' + v) }, { key: 'start_date', label: t('dates'), fmt: (v, r) => f.range(v, r.end_date) },
          { key: 'spend', label: t('spend'), num: true, fmt: (v, r) => f.eur(v) + ' / ' + f.eur(r.budget) },
          { key: 'clicks', label: t('clicks'), num: true, fmt: (v) => f.num(v) }, { key: 'ctr', label: 'CTR', num: true, fmt: (v) => f.pct(v, 2) },
          { key: 'orders', label: t('orders'), num: true }, { key: 'revenue', label: t('attributedSales'), num: true, fmt: (v) => f.eur(v) },
          { key: 'roas', label: 'ROAS', num: true, fmt: (v) => IZ.roasPill(v) }, { key: 'promo_code', label: t('code'), fmt: (v, r) => (v ? v + (r.discount_pct ? ' (−' + f.pct(r.discount_pct, 0) + ')' : '') : '–') }
        ]
      })));

      IZ.charts.bar(mNode, { x: months.map((k) => f.month(k)), series: [
        { name: t('spend'), data: months.map((k) => (mm[k] ? mm[k].s : 0)), color: IZ.charts.PAL[2] },
        { name: t('attributedSales'), data: months.map((k) => (mm[k] ? mm[k].r : 0)), color: IZ.charts.PAL[0] }
      ] });
      IZ.charts.hbar(chNode, { labels: chRows.map((r) => t('mk_' + r.k)), values: chRows.map((r) => r.roas), fmt: (v) => '×' + f.num(v, 2), labelFmt: (v) => '×' + f.num(v, 1),
        colors: chRows.map((r) => (r.roas >= IZ.RULES.roasHigh ? IZ.charts.C.good : r.roas >= IZ.RULES.roasLow ? IZ.charts.C.warn : IZ.charts.C.bad)),
        extra: chRows.map((r) => t('spend') + ': ' + f.eur(r.s) + ' · ' + t('campaignsN', { n: r.n })), right: 50, minHeight: 200 });
      IZ.charts.bar(tNode, { x: keys.map((k) => IZ.bucketLabel(k, g)), stack: true, fmt: (v) => f.num(v), yFmt: (v) => f.numK(v),
        series: srcs.map((s, i) => ({ name: t('src_' + s), data: keys.map((k) => (tm[s] && tm[s][k]) || 0), color: IZ.charts.PAL[i] })) });
    }
  };
})(window);
