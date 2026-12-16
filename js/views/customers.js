/* Hive Gestión · Clientes: activity, recurrence, RFM segments and customer detail. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;

  IZ.SEGMENTS = ['champions', 'loyal', 'new', 'promising', 'at_risk', 'sleeping', 'lost'];
  /* RFM on the whole history, as of the data date. Recency in days, frequency = orders, monetary = net €. */
  IZ.segmentOf = function (r) {
    const rec = D.diff(r.last, IZ.ctx.asOf), age = D.diff(r.first, IZ.ctx.asOf);
    if (rec <= 30 && r.freq >= 8) return 'champions';
    if (rec <= 60 && r.freq >= 4) return 'loyal';
    if (age <= 60 && r.freq <= 2) return 'new';
    if (rec <= 60) return 'promising';
    if (rec <= 180 && r.freq >= 3) return 'at_risk';
    if (rec <= 180) return 'sleeping';
    return 'lost';
  };
  IZ.rfm = function () {
    return IZ.memo('rfm', () => IZ.q(`SELECT customer_id AS id, COUNT(*) AS freq, SUM(net) AS money, MAX(day) AS last, MIN(day) AS first FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id`)
      .map((r) => Object.assign(r, { seg: IZ.segmentOf(r) })));
  };

  IZ.views.customers = {
    render(box) {
      const p = IZ.period();
      const c = IZ.chan('s');
      const cur = IZ.q1(`SELECT COUNT(DISTINCT customer_id) AS n, COUNT(customer_id) AS orders, SUM(CASE WHEN customer_id IS NOT NULL THEN net ELSE 0 END) AS net, COUNT(*) AS all_orders, SUM(net) AS all_net FROM sales s WHERE day BETWEEN ? AND ? ${c.sql}`, [p.from, p.to].concat(c.p));
      const prev = IZ.q1(`SELECT COUNT(DISTINCT customer_id) AS n FROM sales s WHERE day BETWEEN ? AND ? ${c.sql}`, [p.pfrom, p.pto].concat(c.p));
      const newC = IZ.val(`SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ? AND ?` + (IZ.state.channel === 'all' ? '' : ' AND signup_channel = ?'), [p.from, p.to].concat(IZ.state.channel === 'all' ? [] : [IZ.state.channel]));
      const newPrev = IZ.val(`SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ? AND ?` + (IZ.state.channel === 'all' ? '' : ' AND signup_channel = ?'), [p.pfrom, p.pto].concat(IZ.state.channel === 'all' ? [] : [IZ.state.channel]));
      const repeat = IZ.val(`SELECT COUNT(*) FROM (SELECT customer_id FROM sales s WHERE day BETWEEN ? AND ? AND customer_id IS NOT NULL ${c.sql} GROUP BY customer_id
        HAVING COUNT(*) >= 2 OR MIN(day) > (SELECT MIN(day) FROM sales s2 WHERE s2.customer_id = s.customer_id))`, [p.from, p.to].concat(c.p));
      const subs = IZ.val('SELECT COUNT(*) FROM customers WHERE newsletter = 1');

      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_activeCustomers'), f.num(cur.n), { delta: IZ.dlt(cur.n, prev.n, p), sub: t('withPurchase') }),
        IZ.kpi(t('k_newCustomers'), f.num(newC), { delta: IZ.dlt(newC, newPrev, p) }),
        IZ.kpi(t('k_repeatRate'), f.pct(cur.n ? repeat / cur.n : null), { sub: t('repeatHint') }),
        IZ.kpi(t('k_identified'), f.pct(cur.all_orders ? cur.orders / cur.all_orders : null, 0), { sub: t('identifiedHint') }),
        IZ.kpi(t('k_revPerCustomer'), f.eur(cur.n ? cur.net / cur.n : null), { sub: t('netInPeriod') }),
        IZ.kpi(t('k_newsletter'), f.num(subs), { sub: t('newsletterHint') })
      ]));

      /* Segments */
      const rfm = IZ.rfm();
      const seg = {}; IZ.SEGMENTS.forEach((s) => { seg[s] = { n: 0, m: 0 }; });
      rfm.forEach((r) => { seg[r.seg].n++; seg[r.seg].m += r.money; });
      const segNode = IZ.charts.node();
      const segColors = { champions: IZ.charts.PAL[0], loyal: IZ.charts.PAL[0], new: IZ.charts.PAL[1], promising: IZ.charts.PAL[1], at_risk: IZ.charts.PAL[2], sleeping: IZ.charts.PAL[2], lost: IZ.charts.C.prior };
      const segBox = el('div', null, [segNode, el('p', { class: 'muted small', text: t('segHint') })]);

      /* New vs returning by month */
      const months = IZ.buckets(p.from, p.to, 'month');
      const nr = IZ.q(`SELECT substr(s.day, 1, 7) AS k, SUM(CASE WHEN s.day = fc.first THEN 1 ELSE 0 END) AS new_c, COUNT(DISTINCT s.customer_id) AS total_c
        FROM sales s JOIN (SELECT customer_id, MIN(day) AS first FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id) fc ON fc.customer_id = s.customer_id
        WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY 1`, [p.from, p.to].concat(c.p));
      const nm = {}; nr.forEach((r) => { nm[r.k] = r; });
      const nrNode = IZ.charts.node();

      box.appendChild(el('div', { class: 'grid g2' }, [IZ.card(t('segments'), t('segmentsSub'), segBox), IZ.card(t('newVsReturning'), t('newVsReturningSub'), nrNode)]));

      /* Cities */
      const cities = IZ.q(`SELECT cu.city AS name, COUNT(DISTINCT s.customer_id) AS n, SUM(s.net) AS v FROM sales s JOIN customers cu ON cu.id = s.customer_id WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY 1 ORDER BY v DESC LIMIT 10`, [p.from, p.to].concat(c.p));
      const cityNode = IZ.charts.node();
      /* Top customers */
      const segMap = {}; rfm.forEach((r) => { segMap[r.id] = r; });
      const top = IZ.q(`SELECT cu.id, cu.first_name || ' ' || cu.last_name AS name, cu.city, cu.email, cu.newsletter, COUNT(*) AS orders, SUM(s.net) AS net, SUM(s.total) / COUNT(*) AS ticket, MAX(s.day) AS last
        FROM sales s JOIN customers cu ON cu.id = s.customer_id WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY cu.id ORDER BY net DESC LIMIT 1500`, [p.from, p.to].concat(c.p))
        .map((r) => Object.assign(r, { seg: segMap[r.id] ? segMap[r.id].seg : 'new' }));
      box.appendChild(el('div', { class: 'grid g-1-2' }, [
        IZ.card(t('byCity'), t('netSalesSel'), cityNode),
        IZ.card(t('topCustomers'), t('topCustomersSub'), IZ.table({
          rows: top, search: true, searchKeys: ['name', 'city', 'email'], pageSize: 10, sort: 'net', onRow: (r) => IZ.openCustomer(r.id),
          columns: [
            { key: 'name', label: t('customer'), wrap: true }, { key: 'city', label: t('city') }, { key: 'orders', label: t('orders'), num: true },
            { key: 'net', label: t('netSales'), num: true, fmt: (v) => f.eur(v) },
            { key: 'last', label: t('lastPurchase'), fmt: (v) => f.date(v) }, { key: 'seg', label: t('segment'), fmt: (v) => segPill(v) }
          ]
        }))
      ]));

      IZ.charts.hbar(segNode, { labels: IZ.SEGMENTS.map((s) => t('seg_' + s)), values: IZ.SEGMENTS.map((s) => seg[s].n), fmt: (v) => t('customersN', { n: f.num(v) }), labelFmt: (v) => f.num(v), colors: IZ.SEGMENTS.map((s) => segColors[s]), extra: IZ.SEGMENTS.map((s) => t('historicNet') + ': ' + f.eur(seg[s].m)), right: 60 });
      IZ.charts.bar(nrNode, { x: months.map((k) => f.month(k)), stack: true, fmt: (v) => f.num(v), yFmt: (v) => f.numK(v), series: [
        { name: t('returning'), data: months.map((k) => (nm[k] ? nm[k].total_c - nm[k].new_c : 0)), color: IZ.charts.PAL[0] },
        { name: t('newOnes'), data: months.map((k) => (nm[k] ? nm[k].new_c : 0)), color: IZ.charts.PAL[1] }
      ] });
      IZ.charts.hbar(cityNode, { labels: cities.map((r) => r.name), values: cities.map((r) => r.v), fmt: f.eur, labelFmt: f.eurK, extra: cities.map((r) => t('customersN', { n: f.num(r.n) })), right: 60 });
    }
  };
  function segPill(s) {
    const k = { champions: 'good', loyal: 'good', new: 'info', promising: 'info', at_risk: 'warn', sleeping: 'warn', lost: 'neutral' }[s];
    return IZ.pill(k, t('seg_' + s));
  }
  IZ.segPill = segPill;

  IZ.openCustomer = function (id) {
    const nm = IZ.nm();
    const cu = IZ.q1('SELECT * FROM customers WHERE id = ?', [id]);
    const r = IZ.q1('SELECT COUNT(*) AS freq, SUM(net) AS money, SUM(total) AS total, MAX(day) AS last, MIN(day) AS first FROM sales WHERE customer_id = ?', [id]);
    const m = IZ.modal(cu.first_name + ' ' + cu.last_name, { drawer: true });
    m.body.appendChild(el('div', { class: 'toolbar', style: { marginBottom: '12px' } }, [segPill(IZ.segmentOf(r)), cu.newsletter ? IZ.pill('info', t('newsletterYes')) : null, cu.loyalty_card ? IZ.pill('good', t('loyaltyCard')) : null]));
    m.body.appendChild(el('div', { class: 'stats' }, [
      [t('email'), cu.email], [t('city'), cu.city + ' · ' + cu.postal_code], [t('customerSince'), f.date(cu.created_at)], [t('signupChannel'), IZ.chName(cu.signup_channel)],
      [t('orders'), f.num(r.freq)], [t('historicNet'), f.eur(r.money)], [t('k_avgTicket'), f.eur2(r.total / (r.freq || 1))], [t('lastPurchase'), f.date(r.last)]
    ].map((x) => el('div', { class: 'stat' }, [el('div', { class: 't', text: x[0] }), el('div', { class: 'v', text: x[1], style: { fontSize: x[1].length > 18 ? '12px' : '16px' } })]))));
    const cats = IZ.q(`SELECT c.${nm} AS name, SUM(i.qty * i.unit_price) AS v FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id WHERE s.customer_id = ? GROUP BY c.id ORDER BY v DESC LIMIT 5`, [id]);
    const catNode = IZ.charts.node();
    m.body.appendChild(IZ.card(t('favCategories'), t('vatIncl'), catNode));
    const hist = IZ.q('SELECT id, day, channel, items, total FROM sales WHERE customer_id = ? ORDER BY day DESC, id DESC', [id]);
    m.body.appendChild(el('div', { style: { height: '14px' } }));
    m.body.appendChild(IZ.card(t('purchaseHistory'), '', IZ.table({ rows: hist, pageSize: 8, sort: 'day', onRow: (s) => IZ.openSale(s.id), columns: [
      { key: 'id', label: t('ticketNo'), fmt: (v) => '#' + v }, { key: 'day', label: t('date'), fmt: (v) => f.date(v) }, { key: 'channel', label: t('channel'), fmt: (v) => IZ.chName(v) },
      { key: 'items', label: t('units'), num: true }, { key: 'total', label: t('total'), num: true, fmt: (v) => f.eur2(v) }
    ] })));
    m.foot.appendChild(IZ.btn(t('close'), { onclick: m.close }));
    IZ.charts.hbar(catNode, { labels: cats.map((x) => x.name), values: cats.map((x) => x.v), fmt: f.eur2, labelFmt: f.eur, minHeight: 150, right: 70 });
  };
})(window);
