/* Hive Gestión · Inicio: one-screen summary for the owner. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;

  IZ.views.home = {
    render(box) {
      const p = IZ.period();
      const nm = IZ.nm();
      const c = IZ.chan('s');
      const cur = IZ.agg(p.from, p.to), prev = IZ.agg(p.pfrom, p.pto);
      const prods = IZ.productsFull();
      const stockValue = prods.reduce((a, x) => a + (x.active ? x.value : 0), 0);
      const low = prods.filter((x) => x.status === 'low').length, out = prods.filter((x) => x.status === 'out').length;
      const gm = cur.net ? (cur.net - cur.cost) / cur.net : null, gmPrev = prev.net ? (prev.net - prev.cost) / prev.net : null;

      box.appendChild(el('div', { class: 'toolbar' }, [
        IZ.btn(t('newSale'), { kind: 'primary', icon: 'cart', onclick: () => IZ.openSaleForm() }),
        IZ.btn(t('newPO'), { icon: 'truck', onclick: () => IZ.openPOForm() }),
        el('span', { class: 'grow' }),
        el('span', { class: 'muted small', text: t('homeHint') })
      ]));

      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_netSales'), f.eur(cur.net), { delta: IZ.dlt(cur.net, prev.net, p), title: t('netHint'), icon: 'sales' }),
        IZ.kpi(t('k_grossMargin'), f.pct(gm), { delta: gm != null && gmPrev != null && p.hasPrev ? gm - gmPrev : null, deltaLabel: t('ptsVsLY'), sub: f.eur(cur.net - cur.cost), icon: 'leaf' }),
        IZ.kpi(t('k_orders'), f.num(cur.orders), { delta: IZ.dlt(cur.orders, prev.orders, p), icon: 'cart' }),
        IZ.kpi(t('k_avgTicket'), f.eur2(cur.orders ? cur.total / cur.orders : null), { delta: IZ.dlt(cur.total / (cur.orders || 1), prev.total / (prev.orders || 1), p), title: t('vatIncl') }),
        IZ.kpi(t('k_stockValue'), f.eur(stockValue), { sub: t('atCost') + ' · ' + t('today'), icon: 'stock' }),
        IZ.kpi(t('k_stockAlerts'), f.num(low + out), { sub: t('lowOut', { l: low, o: out }), icon: 'alert' })
      ]));

      /* Sales over time vs last year */
      const g = p.gran;
      const keys = IZ.buckets(p.from, p.to, g);
      const be = IZ.bucketExpr(g);
      const curRows = IZ.q(`SELECT ${be} AS k, SUM(net) AS v FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} GROUP BY 1`, [p.from, p.to].concat(c.p));
      const prevRows = p.hasPrev ? IZ.q(`SELECT ${be} AS k, SUM(net) AS v FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} GROUP BY 1`, [p.pfrom, p.pto].concat(c.p)) : [];
      const cm = {}; curRows.forEach((r) => { cm[r.k] = r.v; });
      const shiftKey = (k) => (g === 'month' ? D.addMonths(k + '-01', -12).slice(0, 7) : (g === 'week' ? IZ.buckets(D.addMonths(k, -12), D.addMonths(k, -12), 'week')[0] : D.addMonths(k, -12)));
      const pm = {}; prevRows.forEach((r) => { pm[r.k] = r.v; });
      const evo = IZ.charts.node('tall');
      const series = [{ name: t('thisPeriod'), data: keys.map((k) => cm[k] || 0), area: true }];
      if (p.hasPrev) series.push({ name: t('lastYear'), data: keys.map((k) => (pm[shiftKey(k)] != null ? pm[shiftKey(k)] : null)), prior: true });

      /* Channel split */
      const ch = IZ.q(`SELECT channel, SUM(net) AS v, COUNT(*) AS n, SUM(total) AS tot FROM sales WHERE day BETWEEN ? AND ? GROUP BY 1`, [p.from, p.to]);
      const chm = {}, chr = {}; ch.forEach((r) => { chm[r.channel] = r.v; chr[r.channel] = r; });
      const share = IZ.charts.node();
      const chCard = el('div', null, [share,
        el('div', { class: 'stats', style: { marginTop: '12px', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } }, ['store', 'online'].map((k) => el('div', { class: 'stat' }, [el('div', { class: 't', text: t('ch_' + k) }), el('div', { class: 'v', text: f.eur(chm[k] || 0) }),
          el('div', { class: 'small muted', style: { marginTop: '6px' }, text: t('chTickets') + ': ' + f.num(chr[k] ? chr[k].n : 0) }),
          el('div', { class: 'small muted', text: t('chAvgTicket') + ': ' + f.eur2(chr[k] && chr[k].n ? chr[k].tot / chr[k].n : null) })])))
      ]);

      /* Top categories and products */
      const cats = IZ.q(`SELECT c.${nm} AS name, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v FROM sale_items i JOIN sales s ON s.id = i.sale_id
        JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY c.id ORDER BY v DESC LIMIT 6`, [p.from, p.to].concat(c.p));
      const top = IZ.q(`SELECT p.${nm} AS name, SUM(i.qty) AS u, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v FROM sale_items i JOIN sales s ON s.id = i.sale_id
        JOIN products p ON p.id = i.product_id WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY p.id ORDER BY v DESC LIMIT 8`, [p.from, p.to].concat(c.p));
      const catNode = IZ.charts.node(), topNode = IZ.charts.node();

      box.appendChild(el('div', { class: 'grid g-2-1' }, [
        IZ.card(t('salesEvolution'), t('netSalesBy_' + g), evo),
        IZ.card(t('byChannel'), t('netSalesSel'), chCard)
      ]));

      /* Highlighted recommendations */
      const recs = IZ.insights ? IZ.insights.list().filter((a) => a.level !== 'good').slice(0, 4) : [];
      const recBox = el('div', { class: 'alerts' });
      if (!recs.length) recBox.appendChild(el('div', { class: 'empty', text: t('noAlerts') }));
      recs.forEach((a) => recBox.appendChild(IZ.insights.alertNode(a)));

      box.appendChild(el('div', { class: 'grid g2' }, [
        IZ.card(t('topCategories'), t('netSalesSel'), catNode),
        IZ.card(t('topProducts'), t('netSalesSel'), topNode)
      ]));
      box.appendChild(IZ.card(t('priorityActions'), t('priorityActionsSub'), recBox, IZ.btn(t('seeAll'), { sm: true, icon: 'arrow', onclick: () => { location.hash = '#/insights'; } })));

      IZ.charts.line(evo, { x: keys.map((k) => IZ.bucketLabel(k, g)), series });
      IZ.charts.share(share, { labels: [t('ch_store'), t('ch_online')], values: [chm.store || 0, chm.online || 0], colors: [IZ.charts.C.store, IZ.charts.C.online] });
      IZ.charts.hbar(catNode, { labels: cats.map((r) => r.name), values: cats.map((r) => r.v), fmt: f.eurK, labelFmt: f.eurK });
      IZ.charts.hbar(topNode, { labels: top.map((r) => r.name), values: top.map((r) => r.v), fmt: f.eur, labelFmt: f.eurK, extra: top.map((r) => t('unitsN', { n: f.num(r.u) })), maxLabel: 40, color: IZ.charts.PAL[1] });
    }
  };
})(window);
