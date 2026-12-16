/* Hive Gestión · Ventas: analysis + register a sale (updates stock). */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f;

  IZ.views.sales = {
    render(box) {
      const p = IZ.period();
      const nm = IZ.nm();
      const c = IZ.chan('s');
      const cur = IZ.agg(p.from, p.to), prev = IZ.agg(p.pfrom, p.pto);
      box.appendChild(el('div', { class: 'toolbar' }, [IZ.btn(t('newSale'), { kind: 'primary', icon: 'cart', onclick: () => IZ.openSaleForm() })]));
      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_netSales'), f.eur(cur.net), { delta: IZ.dlt(cur.net, prev.net, p), title: t('netHint') }),
        IZ.kpi(t('k_grossSales'), f.eur(cur.total), { delta: IZ.dlt(cur.total, prev.total, p), sub: t('vatIncl') }),
        IZ.kpi(t('k_orders'), f.num(cur.orders), { delta: IZ.dlt(cur.orders, prev.orders, p) }),
        IZ.kpi(t('k_avgTicket'), f.eur2(cur.orders ? cur.total / cur.orders : null), { delta: IZ.dlt(cur.total / (cur.orders || 1), prev.total / (prev.orders || 1), p) }),
        IZ.kpi(t('k_unitsPerTicket'), f.num(cur.orders ? cur.items / cur.orders : null, 2), { delta: IZ.dlt(cur.items / (cur.orders || 1), prev.items / (prev.orders || 1), p) }),
        IZ.kpi(t('k_discounts'), f.eur(cur.discount), { sub: f.pct(cur.total ? cur.discount / (cur.total + cur.discount) : 0) + ' ' + t('ofGross'), delta: IZ.dlt(cur.discount, prev.discount, p), goodUp: false })
      ]));

      /* Evolution by channel (stacked) */
      const g = p.gran, keys = IZ.buckets(p.from, p.to, g), be = IZ.bucketExpr(g);
      const rows = IZ.q(`SELECT ${be} AS k, channel, SUM(net) AS v FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} GROUP BY 1, 2`, [p.from, p.to].concat(c.p));
      const m = { store: {}, online: {} };
      rows.forEach((r) => { m[r.channel][r.k] = r.v; });
      const chans = IZ.state.channel === 'all' ? ['store', 'online'] : [IZ.state.channel];
      const evo = IZ.charts.node('tall');

      /* Categories with margin */
      const cats = IZ.q(`SELECT c.${nm} AS name, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v, SUM(i.qty * i.unit_cost) AS cost
        FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id
        WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY c.id ORDER BY v DESC`, [p.from, p.to].concat(c.p));
      const catNode = IZ.charts.node();

      /* Heatmap weekday × hour (tickets) */
      const heat = IZ.q(`SELECT CAST(strftime('%w', day) AS INTEGER) AS wd, hour, COUNT(*) AS n FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} GROUP BY 1, 2`, [p.from, p.to].concat(c.p));
      const hours = [];
      const hs = new Set(heat.map((h) => h.hour));
      for (let h = 0; h < 24; h++) if (hs.has(h)) hours.push(h);
      const wdOrder = [1, 2, 3, 4, 5, 6, 0];
      const weeks = Math.max(1, p.days / 7);
      const heatData = heat.map((h) => [hours.indexOf(h.hour), wdOrder.indexOf(h.wd), Math.round((h.n / weeks) * 10) / 10]);
      const heatNode = IZ.charts.node('tall');

      /* Payment methods */
      const pay = IZ.q(`SELECT payment, SUM(total) AS v FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} GROUP BY 1 ORDER BY v DESC`, [p.from, p.to].concat(c.p));
      const payNode = IZ.charts.node();

      box.appendChild(el('div', { class: 'grid g-2-1' }, [
        IZ.card(t('salesEvolution'), t('netSalesBy_' + g), evo),
        IZ.card(t('byCategory'), t('netSalesMargin'), catNode)
      ]));
      box.appendChild(el('div', { class: 'grid g-2-1' }, [
        IZ.card(t('whenSell'), t('whenSellSub'), heatNode),
        IZ.card(t('paymentMethods'), t('grossSalesSel'), el('div', null, [payNode, el('p', { class: 'muted small', text: t('paymentHint') })]))
      ]));

      /* Top products */
      const top = IZ.q(`SELECT p.id, p.sku, p.${nm} AS name, c.${nm} AS category, SUM(i.qty) AS units, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS net,
        SUM(i.qty * i.unit_cost) AS cost, COUNT(DISTINCT i.sale_id) AS tickets
        FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id
        WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY p.id ORDER BY net DESC`, [p.from, p.to].concat(c.p)).map((r) => Object.assign(r, { margin: r.net ? (r.net - r.cost) / r.net : 0, share: cur.net ? r.net / cur.net : 0 }));
      box.appendChild(IZ.card(t('productRanking'), t('productRankingSub'), IZ.table({
        rows: top, sort: 'net', search: true, searchKeys: ['sku', 'name', 'category'], pageSize: 10,
        onRow: (r) => IZ.openProduct(r.id),
        columns: [
          { key: 'sku', label: 'SKU' }, { key: 'name', label: t('product'), wrap: true }, { key: 'category', label: t('category') },
          { key: 'units', label: t('units'), num: true, fmt: (v) => f.num(v) }, { key: 'tickets', label: t('tickets'), num: true, fmt: (v) => f.num(v) },
          { key: 'net', label: t('netSales'), num: true, fmt: (v) => f.eur(v) }, { key: 'share', label: t('share'), num: true, fmt: (v) => f.pct(v) },
          { key: 'margin', label: t('marginPct'), num: true, fmt: (v) => f.pct(v) }
        ]
      })));

      /* Latest sales list */
      const list = IZ.q(`SELECT s.id, s.day, s.hour, s.channel, s.items, s.total, s.payment, s.campaign_id, cu.first_name || ' ' || cu.last_name AS customer
        FROM sales s LEFT JOIN customers cu ON cu.id = s.customer_id WHERE s.day BETWEEN ? AND ? ${c.sql} ORDER BY s.day DESC, s.hour DESC, s.id DESC LIMIT 1000`, [p.from, p.to].concat(c.p));
      box.appendChild(IZ.card(t('latestSales'), t('latestSalesSub'), IZ.table({
        rows: list, search: true, searchKeys: ['id', 'customer', 'day'], pageSize: 10, sort: 'id',
        onRow: (r) => IZ.openSale(r.id),
        columns: [
          { key: 'id', label: t('ticketNo'), num: true, fmt: (v) => '#' + v }, { key: 'day', label: t('date'), fmt: (v, r) => f.date(v) + ' · ' + String(r.hour).padStart(2, '0') + ' h' },
          { key: 'channel', label: t('channel'), fmt: (v) => IZ.pill(v === 'store' ? 'good' : 'info', IZ.chName(v)) },
          { key: 'customer', label: t('customer'), fmt: (v) => v || t('anonymous') }, { key: 'items', label: t('units'), num: true },
          { key: 'payment', label: t('payment'), fmt: (v) => t('pay_' + v) }, { key: 'total', label: t('total'), num: true, fmt: (v) => f.eur2(v) }
        ]
      })));

      IZ.charts.bar(evo, { x: keys.map((k) => IZ.bucketLabel(k, g)), stack: true, series: chans.map((ch) => ({ name: IZ.chName(ch), data: keys.map((k) => m[ch][k] || 0), color: IZ.charts.C[ch] })) });
      IZ.charts.hbar(catNode, { labels: cats.map((r) => r.name), values: cats.map((r) => r.v), fmt: f.eur, labelFmt: f.eurK, extra: cats.map((r) => t('marginPct') + ': ' + f.pct(r.v ? (r.v - r.cost) / r.v : 0)), right: 70 });
      IZ.charts.heat(heatNode, { x: hours.map((h) => h + 'h'), y: wdOrder.map((w) => t('wd_' + w)), data: heatData, fmt: (v) => t('ticketsPerWeek', { n: f.num(v, 1) }) });
      IZ.charts.hbar(payNode, { labels: pay.map((r) => t('pay_' + r.payment)), values: pay.map((r) => r.v), fmt: f.eur, labelFmt: (v) => f.pct(v / (cur.total || 1), 0), minHeight: 150, color: IZ.charts.PAL[1], right: 50 });
    }
  };

  /* ---------- Sale detail ---------- */
  IZ.openSale = function (id) {
    const nm = IZ.nm();
    const s = IZ.q1(`SELECT s.*, cu.first_name || ' ' || cu.last_name AS customer, e.first_name || ' ' || e.last_name AS employee, ca.${nm} AS campaign
      FROM sales s LEFT JOIN customers cu ON cu.id = s.customer_id LEFT JOIN employees e ON e.id = s.employee_id LEFT JOIN campaigns ca ON ca.id = s.campaign_id WHERE s.id = ?`, [id]);
    const items = IZ.q(`SELECT p.sku, p.${nm} AS name, i.qty, i.unit_price, ROUND(i.qty * i.unit_price, 2) AS total, i.vat_rate FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ?`, [id]);
    const m = IZ.modal(t('ticketNo') + ' #' + id);
    m.body.appendChild(el('div', { class: 'stats' }, [
      [t('date'), f.date(s.day) + ' · ' + String(s.hour).padStart(2, '0') + ' h'], [t('channel'), IZ.chName(s.channel)], [t('customer'), s.customer || t('anonymous')],
      [t('payment'), t('pay_' + s.payment)], [t('total'), f.eur2(s.total)], [t('vat'), f.eur2(s.vat)]
    ].concat(s.employee ? [[t('attendedBy'), s.employee]] : []).concat(s.campaign ? [[t('campaign'), s.campaign]] : []).map((x) => el('div', { class: 'stat' }, [el('div', { class: 't', text: x[0] }), el('div', { class: 'v', text: x[1], style: { fontSize: '14px' } })]))));
    m.body.appendChild(IZ.table({ rows: items, paginate: false, columns: [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: t('product'), wrap: true }, { key: 'qty', label: t('units'), num: true },
      { key: 'unit_price', label: t('unitPrice'), num: true, fmt: (v) => f.eur2(v) }, { key: 'vat_rate', label: t('vat'), num: true, fmt: (v) => f.pct(v, 0) },
      { key: 'total', label: t('total'), num: true, fmt: (v) => f.eur2(v) }
    ] }));
    m.foot.appendChild(IZ.btn(t('close'), { onclick: m.close }));
  };

  /* ---------- Register a sale (writes sales + sale_items and lowers stock) ---------- */
  IZ.openSaleForm = function () {
    const nm = IZ.nm();
    const m = IZ.modal(t('newSale'), { wide: true });
    const lines = new Map(); // product id -> {p, qty}
    const channel = IZ.select([['store', t('ch_store')], ['online', t('ch_online')]], 'store');
    const payment = IZ.select([['card', t('pay_card')], ['cash', t('pay_cash')], ['bizum', t('pay_bizum')], ['paypal', t('pay_paypal')]], 'card');
    const custSearch = el('input', { class: 'inp', type: 'search', placeholder: t('customerSearch') });
    let customer = null;
    const custBox = el('div');
    const custLabel = el('div', { class: 'small muted', text: t('anonymous') });
    const discount = el('input', { class: 'inp', type: 'number', min: '0', max: '50', step: '1', value: '0' });
    const prodSearch = el('input', { class: 'inp', type: 'search', placeholder: t('productSearch') });
    const prodBox = el('div');
    const linesBox = el('div');
    const totalLbl = el('div', { class: 'grow' });
    const errLbl = el('div', { class: 'err' });

    custSearch.addEventListener('input', IZ.debounce(() => {
      IZ.clear(custBox);
      const q = custSearch.value.trim();
      if (q.length < 2) return;
      const rs = IZ.q(`SELECT id, first_name || ' ' || last_name AS name, email, city FROM customers WHERE (first_name || ' ' || last_name) LIKE ? OR email LIKE ? ORDER BY id DESC LIMIT 8`, ['%' + q + '%', '%' + q + '%']);
      const list = el('div', { class: 'search-results' });
      rs.forEach((r) => list.appendChild(el('button', { type: 'button', onclick: () => { customer = r; custLabel.textContent = r.name + ' · ' + r.email; IZ.clear(custBox); custSearch.value = ''; } }, [el('span', { text: r.name }), el('span', { class: 'muted', text: r.city })])));
      if (!rs.length) list.appendChild(el('div', { class: 'empty', text: t('noData') }));
      custBox.appendChild(list);
    }, 150));

    prodSearch.addEventListener('input', IZ.debounce(() => {
      IZ.clear(prodBox);
      const q = prodSearch.value.trim();
      if (q.length < 2) return;
      const rs = IZ.q(`SELECT id, sku, ${nm} AS name, price, stock, vat_rate, unit_cost FROM products WHERE active = 1 AND (${nm} LIKE ? OR sku LIKE ?) ORDER BY stock > 0 DESC, ${nm} LIMIT 10`, ['%' + q + '%', '%' + q + '%']);
      const list = el('div', { class: 'search-results' });
      rs.forEach((r) => list.appendChild(el('button', { type: 'button', disabled: r.stock <= 0, onclick: () => { addLine(r); IZ.clear(prodBox); prodSearch.value = ''; prodSearch.focus(); } }, [
        el('span', { text: r.sku + ' · ' + r.name }), el('span', { class: 'muted', text: f.eur2(r.price) + ' · ' + t('stockN', { n: r.stock }) })])));
      if (!rs.length) list.appendChild(el('div', { class: 'empty', text: t('noData') }));
      prodBox.appendChild(list);
    }, 150));

    function addLine(p) { const l = lines.get(p.id); if (l) l.qty = Math.min(p.stock, l.qty + 1); else lines.set(p.id, { p, qty: 1 }); renderLines(); }
    function totals() {
      const d = Math.min(50, Math.max(0, Number(discount.value) || 0)) / 100;
      let total = 0, net = 0, cost = 0, items = 0, disc = 0;
      lines.forEach((l) => { const unit = Math.round(l.p.price * (1 - d) * 100) / 100; const lt = unit * l.qty; total += lt; net += lt / (1 + l.p.vat_rate); cost += l.p.unit_cost * l.qty; items += l.qty; disc += (l.p.price - unit) * l.qty; });
      return { d, total, net, cost, items, disc };
    }
    function renderLines() {
      IZ.clear(linesBox);
      if (!lines.size) { linesBox.appendChild(el('div', { class: 'empty', text: t('noLines') })); }
      else {
        const tb = el('tbody');
        lines.forEach((l, id) => {
          const q = el('input', { class: 'inp', type: 'number', min: '1', max: String(l.p.stock), value: String(l.qty), 'aria-label': t('units') });
          q.addEventListener('input', () => {
            const want = Math.floor(Number(q.value) || 1);
            l.qty = Math.max(1, Math.min(l.p.stock, want));
            errLbl.textContent = want > l.p.stock ? t('errStock', { p: l.p.name, n: l.p.stock }) : '';
            updateTotal();
          });
          q.addEventListener('change', () => { q.value = String(l.qty); });
          tb.appendChild(el('tr', null, [
            el('td', { class: 'wrap', text: l.p.sku + ' · ' + l.p.name }), el('td', { class: 'num', text: f.eur2(l.p.price) }),
            el('td', { class: 'num', text: t('stockN', { n: l.p.stock }) }), el('td', null, q),
            el('td', null, IZ.btn('', { sm: true, icon: 'x', title: t('remove'), onclick: () => { lines.delete(id); renderLines(); } }))
          ]));
        });
        linesBox.appendChild(el('div', { class: 'tbl-wrap lines-tbl' }, el('table', { class: 'tbl' }, [
          el('thead', null, el('tr', null, [t('product'), t('price'), t('stock'), t('units'), ''].map((h, i) => el('th', { class: i === 1 || i === 2 ? 'num' : '', text: h })))), tb])));
      }
      updateTotal();
    }
    function updateTotal() { const x = totals(); totalLbl.textContent = t('saleTotal', { n: f.num(x.items), t: f.eur2(x.total), v: f.eur2(x.total - x.net) }); }
    discount.addEventListener('input', updateTotal);

    const form = el('div', { class: 'form' }, [
      IZ.field(t('channel'), channel), IZ.field(t('payment'), payment),
      el('div', { class: 'field full' }, [el('label', { text: t('customerOptional') }), custSearch, custBox, custLabel]),
      el('div', { class: 'field full' }, [el('label', { text: t('addProducts') }), prodSearch, prodBox]),
      el('div', { class: 'full' }, linesBox),
      IZ.field(t('discountPct'), discount, t('discountHint'))
    ]);
    m.body.appendChild(form);
    renderLines();
    m.foot.appendChild(totalLbl);
    m.foot.appendChild(errLbl);
    m.foot.appendChild(IZ.btn(t('cancel'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(t('saveSale'), { kind: 'primary', icon: 'check', onclick: save }));

    function save() {
      errLbl.textContent = '';
      if (!lines.size) { errLbl.textContent = t('errNoLines'); return; }
      /* re-check stock against the database right before writing */
      for (const [id, l] of lines) {
        const st = IZ.val('SELECT stock FROM products WHERE id = ?', [id]);
        if (l.qty > st) { errLbl.textContent = t('errStock', { p: l.p.name, n: st }); return; }
      }
      const x = totals();
      const sid = IZ.nextId('sales');
      let iid = IZ.nextId('sale_items');
      const now = new Date();
      const day = IZ.ctx.asOf;
      const stmts = [[`INSERT INTO sales (id, day, hour, channel, customer_id, employee_id, campaign_id, payment, items, total, net, vat, cost, discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [sid, day, now.getHours(), channel.value, customer ? customer.id : null, null, null, payment.value, x.items, r2(x.total), r2(x.net), r2(x.total - x.net), r2(x.cost), r2(x.disc)]]];
      lines.forEach((l, id) => {
        const unit = Math.round(l.p.price * (1 - x.d) * 100) / 100;
        stmts.push(['INSERT INTO sale_items (id, sale_id, product_id, qty, unit_price, unit_cost, vat_rate) VALUES (?,?,?,?,?,?,?)', [iid++, sid, id, l.qty, unit, l.p.unit_cost, l.p.vat_rate]]);
        stmts.push(['UPDATE products SET stock = stock - ? WHERE id = ?', [l.qty, id]]);
      });
      try { IZ.write(stmts); } catch (e) { errLbl.textContent = e.message; return; }
      m.close();
      IZ.toast(t('saleSaved', { id: sid, t: f.eur2(x.total) }));
      IZ.refresh();
    }
  };
  const r2 = (v) => Math.round(v * 100) / 100;
})(window);
