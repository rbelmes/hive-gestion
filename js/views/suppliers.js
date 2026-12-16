/* Hive Gestión · Proveedores y compras: supplier performance, purchase orders, receive goods (raises stock). */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;
  let poFilter = 'pending';

  IZ.supplierStats = function (from, to) {
    return IZ.q(`SELECT su.id, su.name, su.city, su.province, su.lead_time_days AS lead, su.payment_terms_days AS terms, su.local_basque AS local, su.organic_cert AS cert,
        (SELECT COUNT(*) FROM products p WHERE p.supplier_id = su.id AND p.active = 1) AS products,
        COUNT(po.id) AS orders, COALESCE(SUM(po.net), 0) AS net,
        SUM(CASE WHEN po.status = 'received' THEN 1 ELSE 0 END) AS received,
        SUM(CASE WHEN po.status = 'received' AND po.received_on <= po.expected_on THEN 1 ELSE 0 END) AS on_time,
        AVG(CASE WHEN po.status = 'received' THEN julianday(po.received_on) - julianday(po.ordered_on) END) AS real_lead
      FROM suppliers su LEFT JOIN purchase_orders po ON po.supplier_id = su.id AND po.ordered_on BETWEEN ? AND ? AND po.status != 'cancelled'
      GROUP BY su.id ORDER BY net DESC`, [from, to]).map((r) => Object.assign(r, { onTime: r.received ? r.on_time / r.received : null }));
  };

  IZ.views.suppliers = {
    channel: false,
    render(box) {
      const p = IZ.period();
      const nm = IZ.nm();
      const po = IZ.q1(`SELECT COUNT(*) AS n, COALESCE(SUM(net),0) AS net FROM purchase_orders WHERE ordered_on BETWEEN ? AND ? AND status != 'cancelled'`, [p.from, p.to]);
      const poPrev = IZ.q1(`SELECT COUNT(*) AS n, COALESCE(SUM(net),0) AS net FROM purchase_orders WHERE ordered_on BETWEEN ? AND ? AND status != 'cancelled'`, [p.pfrom, p.pto]);
      const pend = IZ.q1(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS v, SUM(CASE WHEN expected_on < ? THEN 1 ELSE 0 END) AS late FROM purchase_orders WHERE status = 'pending'`, [IZ.ctx.asOf]);
      const stats = IZ.supplierStats(p.from, p.to);
      const rec = stats.reduce((a, s) => a + s.received, 0), ot = stats.reduce((a, s) => a + s.on_time, 0);
      const lead = IZ.val(`SELECT AVG(julianday(received_on) - julianday(ordered_on)) FROM purchase_orders WHERE status = 'received' AND ordered_on BETWEEN ? AND ?`, [p.from, p.to]);
      const localShare = stats.reduce((a, s) => a + (s.local ? s.net : 0), 0) / (po.net || 1);

      box.appendChild(el('div', { class: 'toolbar' }, [IZ.btn(t('newPO'), { kind: 'primary', icon: 'truck', onclick: () => IZ.openPOForm() })]));
      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_purchases'), f.eur(po.net), { delta: IZ.dlt(po.net, poPrev.net, p), goodUp: false, sub: t('netOfVat') }),
        IZ.kpi(t('k_poCount'), f.num(po.n), { delta: IZ.dlt(po.n, poPrev.n, p), goodUp: false }),
        IZ.kpi(t('k_pending'), f.num(pend.n), { sub: f.eur(pend.v) + (pend.late ? ' · ' + t('lateN', { n: pend.late }) : '') }),
        IZ.kpi(t('k_onTime'), f.pct(rec ? ot / rec : null), { sub: t('onTimeHint') }),
        IZ.kpi(t('k_realLead'), f.num(lead, 1) + ' ' + t('days'), { sub: t('realLeadHint') }),
        IZ.kpi(t('k_localShare'), f.pct(localShare, 0), { sub: t('localShareHint'), icon: 'leaf' })
      ]));

      const months = IZ.buckets(p.from, p.to, 'month');
      const byM = IZ.q(`SELECT substr(ordered_on, 1, 7) AS k, SUM(net) AS v FROM purchase_orders WHERE ordered_on BETWEEN ? AND ? AND status != 'cancelled' GROUP BY 1`, [p.from, p.to]);
      const mm = {}; byM.forEach((r) => { mm[r.k] = r.v; });
      const mNode = IZ.charts.node(), topNode = IZ.charts.node();
      const top = stats.filter((s) => s.net > 0).slice(0, 10);
      box.appendChild(el('div', { class: 'grid g2' }, [IZ.card(t('purchasesByMonth'), t('netOfVat'), mNode), IZ.card(t('topSuppliers'), t('purchasesPeriod'), topNode)]));

      box.appendChild(IZ.card(t('suppliers'), t('suppliersSub'), IZ.table({
        rows: stats, search: true, searchKeys: ['name', 'city', 'province'], pageSize: 10, sort: 'net',
        onRow: (r) => IZ.openSupplier(r.id),
        columns: [
          { key: 'name', label: t('supplier'), wrap: true, fmt: (v, r) => el('span', null, [v + ' ', r.local ? IZ.pill('info', t('localBasque')) : null]) },
          { key: 'city', label: t('city'), fmt: (v, r) => IZ.place(v, r.province) }, { key: 'products', label: t('products'), num: true },
          { key: 'orders', label: t('orders'), num: true }, { key: 'net', label: t('purchases'), num: true, fmt: (v) => f.eur(v) },
          { key: 'lead', label: t('promisedLead'), num: true, fmt: (v) => t('daysN', { n: v }) }, { key: 'real_lead', label: t('realLead'), num: true, fmt: (v) => (v == null ? '–' : t('daysN', { n: f.num(v, 1) })) },
          { key: 'onTime', label: t('onTime'), num: true, fmt: (v) => (v == null ? '–' : IZ.pill(v >= IZ.RULES.onTimeMin ? 'good' : v >= 0.75 ? 'warn' : 'bad', f.pct(v, 0))) },
          { key: 'terms', label: t('paymentTerms'), num: true, fmt: (v) => t('daysN', { n: v }) }
        ]
      })));

      /* Purchase orders */
      const poSel = IZ.select([['pending', t('po_pending')], ['received', t('po_received')], ['cancelled', t('po_cancelled')], ['all', t('allStatus')]], poFilter, { 'aria-label': t('status') });
      const loadPO = () => IZ.q(`SELECT po.id, su.name AS supplier, po.supplier_id, po.ordered_on, po.expected_on, po.received_on, po.status, po.total,
          (SELECT COUNT(*) FROM purchase_items pi WHERE pi.po_id = po.id) AS lines
        FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id
        WHERE (? = 'all' OR po.status = ?) AND (po.status = 'pending' OR po.ordered_on BETWEEN ? AND ?) ORDER BY po.id DESC LIMIT 2000`, [poFilter, poFilter, p.from, p.to]);
      const poTable = IZ.table({
        rows: loadPO(), search: true, searchKeys: ['id', 'supplier'], pageSize: 10, sort: 'id', tools: [poSel],
        onRow: (r) => IZ.openPO(r.id),
        columns: [
          { key: 'id', label: t('poNo'), num: true, fmt: (v) => 'PO-' + v }, { key: 'supplier', label: t('supplier'), wrap: true },
          { key: 'ordered_on', label: t('orderedOn'), fmt: (v) => f.date(v) }, { key: 'expected_on', label: t('expectedOn'), fmt: (v) => f.date(v) },
          { key: 'received_on', label: t('receivedOn'), fmt: (v) => (v ? f.date(v) : '–') }, { key: 'lines', label: t('lines'), num: true },
          { key: 'total', label: t('total'), num: true, fmt: (v) => f.eur2(v) },
          { key: 'status', label: t('status'), fmt: (v, r) => poPill(r) },
          { key: '_act', label: '', sort: false, fmt: (v, r) => (r.status === 'pending' ? IZ.btn(t('receive'), { sm: true, kind: 'primary', icon: 'check', onclick: () => IZ.receivePO(r.id) }) : '') }
        ]
      });
      poSel.addEventListener('change', () => { poFilter = poSel.value; poTable.refresh(loadPO()); });
      box.appendChild(IZ.card(t('purchaseOrders'), t('purchaseOrdersSub'), poTable));

      IZ.charts.bar(mNode, { x: months.map((k) => f.month(k)), series: [{ name: t('purchases'), data: months.map((k) => mm[k] || 0), color: IZ.charts.PAL[2] }] });
      IZ.charts.hbar(topNode, { labels: top.map((s) => s.name), values: top.map((s) => s.net), fmt: f.eur, labelFmt: f.eurK, extra: top.map((s) => t('ordersN', { n: s.orders })), color: IZ.charts.PAL[2], maxLabel: 30, right: 60 });
    }
  };
  function poPill(r) {
    if (r.status === 'received') return IZ.pill(r.received_on <= r.expected_on ? 'good' : 'warn', r.received_on <= r.expected_on ? t('po_onTime') : t('po_late'));
    if (r.status === 'cancelled') return IZ.pill('neutral', t('po_cancelled'));
    return r.expected_on < IZ.ctx.asOf ? IZ.pill('bad', t('po_overdue'), 'alert') : IZ.pill('info', t('po_pending'));
  }

  IZ.openSupplier = function (id) {
    const nm = IZ.nm();
    const s = IZ.q1('SELECT * FROM suppliers WHERE id = ?', [id]);
    const st = IZ.supplierStats(D.add(IZ.ctx.asOf, -364), IZ.ctx.asOf).find((x) => x.id === id) || {};
    const m = IZ.modal(s.name, { drawer: true });
    m.body.appendChild(el('div', { class: 'stats' }, [
      [t('city'), IZ.place(s.city, s.province)], [t('email'), s.email], [t('promisedLead'), t('daysN', { n: s.lead_time_days })], [t('paymentTerms'), t('daysN', { n: s.payment_terms_days })],
      [t('purchases12m'), f.eur(st.net)], [t('orders12m'), f.num(st.orders)], [t('onTime'), st.onTime == null ? '–' : f.pct(st.onTime, 0)], [t('organicCert'), s.organic_cert ? t('yes') : t('no')]
    ].map((x) => el('div', { class: 'stat' }, [el('div', { class: 't', text: x[0] }), el('div', { class: 'v', text: x[1], style: { fontSize: x[1].length > 18 ? '12px' : '16px' } })]))));
    const prods = IZ.productsFull().filter((p) => p.supplier_id === id);
    const need = prods.filter((p) => p.active && (p.status === 'low' || p.status === 'out'));
    m.body.appendChild(IZ.card(t('products'), t('supplierProductsSub'), IZ.table({ rows: prods, pageSize: 8, sort: 'status', dir: 'asc', onRow: (r) => { m.close(); IZ.openProduct(r.id); }, columns: [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: t('product'), wrap: true }, { key: 'stock', label: t('stock'), num: true }, { key: 'min_stock', label: t('minStock'), num: true },
      { key: 'unit_cost', label: t('unitCost'), num: true, fmt: (v) => f.eur2(v) }, { key: 'status', label: t('status'), sortKey: 'statusOrder', fmt: (v) => IZ.stockPill(v) }
    ] })));
    const orders = IZ.q(`SELECT id, ordered_on, expected_on, received_on, status, total FROM purchase_orders WHERE supplier_id = ? ORDER BY id DESC LIMIT 30`, [id]);
    m.body.appendChild(el('div', { style: { height: '14px' } }));
    m.body.appendChild(IZ.card(t('lastOrders'), '', IZ.table({ rows: orders, pageSize: 8, sort: 'id', onRow: (r) => IZ.openPO(r.id), columns: [
      { key: 'id', label: t('poNo'), fmt: (v) => 'PO-' + v }, { key: 'ordered_on', label: t('orderedOn'), fmt: (v) => f.date(v) },
      { key: 'received_on', label: t('receivedOn'), fmt: (v) => (v ? f.date(v) : '–') }, { key: 'total', label: t('total'), num: true, fmt: (v) => f.eur2(v) },
      { key: 'status', label: t('status'), fmt: (v, r) => poPill(r) }
    ] })));
    m.foot.appendChild(IZ.btn(t('close'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(need.length ? t('orderMissingN', { n: need.length }) : t('newPO'), { kind: 'primary', icon: 'truck', onclick: () => { m.close(); IZ.openPOForm(id, need.map((p) => ({ id: p.id, qty: Math.max(p.reorder_qty, p.min_stock - p.stock) }))); } }));
  };

  IZ.openPO = function (id) {
    const nm = IZ.nm();
    const po = IZ.q1('SELECT po.*, su.name AS supplier FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id WHERE po.id = ?', [id]);
    const items = IZ.q(`SELECT p.sku, p.${nm} AS name, pi.qty, pi.unit_cost, pi.vat_rate, ROUND(pi.qty * pi.unit_cost, 2) AS net FROM purchase_items pi JOIN products p ON p.id = pi.product_id WHERE pi.po_id = ?`, [id]);
    const m = IZ.modal('PO-' + id + ' · ' + po.supplier);
    m.body.appendChild(el('div', { class: 'stats' }, [
      [t('orderedOn'), f.date(po.ordered_on)], [t('expectedOn'), f.date(po.expected_on)], [t('receivedOn'), po.received_on ? f.date(po.received_on) : '–'],
      [t('net'), f.eur2(po.net)], [t('vat'), f.eur2(po.vat)], [t('total'), f.eur2(po.total)]
    ].map((x) => el('div', { class: 'stat' }, [el('div', { class: 't', text: x[0] }), el('div', { class: 'v', text: x[1], style: { fontSize: '15px' } })]))));
    m.body.appendChild(el('div', { style: { marginBottom: '10px' } }, poPill(po)));
    if (po.note) m.body.appendChild(el('p', { class: 'muted', text: po.note }));
    m.body.appendChild(IZ.table({ rows: items, paginate: false, columns: [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: t('product'), wrap: true }, { key: 'qty', label: t('units'), num: true },
      { key: 'unit_cost', label: t('unitCost'), num: true, fmt: (v) => f.eur2(v) }, { key: 'net', label: t('net'), num: true, fmt: (v) => f.eur2(v) }
    ] }));
    m.foot.appendChild(IZ.btn(t('close'), { onclick: m.close }));
    if (po.status === 'pending') {
      m.foot.appendChild(IZ.btn(t('cancelPO'), { kind: 'danger', onclick: () => { IZ.write([["UPDATE purchase_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'", [id]]]); m.close(); IZ.toast(t('poCancelled', { id })); IZ.refresh(); } }));
      m.foot.appendChild(IZ.btn(t('receiveGoods'), { kind: 'primary', icon: 'check', onclick: () => { m.close(); IZ.receivePO(id); } }));
    }
  };

  /* Receiving: marks the order as received today and adds every line to stock. */
  IZ.receivePO = function (id) {
    const po = IZ.q1("SELECT * FROM purchase_orders WHERE id = ? AND status = 'pending'", [id]);
    if (!po.id) return;
    const items = IZ.q('SELECT product_id, qty FROM purchase_items WHERE po_id = ?', [id]);
    const stmts = [["UPDATE purchase_orders SET status = 'received', received_on = ? WHERE id = ?", [IZ.ctx.asOf, id]]];
    items.forEach((i) => stmts.push(['UPDATE products SET stock = stock + ? WHERE id = ?', [i.qty, i.product_id]]));
    IZ.write(stmts);
    IZ.toast(t('poReceived', { id, n: items.reduce((a, i) => a + i.qty, 0) }));
    IZ.refresh();
  };

  /* New purchase order. supplierId and preset lines are optional (used by Stock and Recommendations). */
  IZ.openPOForm = function (supplierId, preset) {
    const nm = IZ.nm();
    const sups = IZ.q('SELECT id, name, lead_time_days AS lead FROM suppliers ORDER BY name');
    const m = IZ.modal(t('newPO'), { wide: true });
    const sSel = IZ.select(sups.map((s) => [s.id, s.name]), supplierId || sups[0].id);
    const note = el('input', { class: 'inp', type: 'text', maxlength: '140', placeholder: t('notePh') });
    const linesBox = el('div');
    const totalLbl = el('div', { class: 'grow' });
    const err = el('div', { class: 'err' });
    let qty = {};
    function load(useSuggest) {
      const prods = IZ.productsFull().filter((p) => p.supplier_id === Number(sSel.value) && p.active);
      if (useSuggest) {
        qty = {};
        if (preset && Number(sSel.value) === supplierId) preset.forEach((x) => { qty[x.id] = x.qty; });
        else prods.filter((p) => p.status === 'low' || p.status === 'out').forEach((p) => { qty[p.id] = Math.max(p.reorder_qty, p.min_stock - p.stock); });
      }
      IZ.clear(linesBox);
      const tb = el('tbody');
      prods.sort((a, b) => (qty[b.id] ? 1 : 0) - (qty[a.id] ? 1 : 0) || a.sku.localeCompare(b.sku)).forEach((p) => {
        const q = el('input', { class: 'inp', type: 'number', min: '0', step: '1', value: String(qty[p.id] || 0), 'aria-label': t('units') + ' ' + p.name });
        q.addEventListener('input', () => { qty[p.id] = Math.max(0, Math.floor(Number(q.value) || 0)); upd(); });
        tb.appendChild(el('tr', null, [el('td', { text: p.sku }), el('td', { class: 'wrap', text: p.name }), el('td', null, IZ.stockPill(p.status)),
          el('td', { class: 'num', text: f.num(p.stock) + ' / ' + f.num(p.min_stock) }), el('td', { class: 'num', text: f.eur2(p.unit_cost) }), el('td', null, q)]));
      });
      linesBox.appendChild(el('div', { class: 'tbl-wrap lines-tbl', style: { maxHeight: '380px', overflowY: 'auto' } }, el('table', { class: 'tbl' }, [
        el('thead', null, el('tr', null, ['SKU', t('product'), t('status'), t('stockMin'), t('unitCost'), t('units')].map((h, i) => el('th', { class: i === 3 || i === 4 ? 'num' : '', text: h })))), tb])));
      upd();
    }
    function totals() {
      const prods = IZ.q('SELECT id, unit_cost, vat_rate FROM products WHERE supplier_id = ?', [Number(sSel.value)]);
      let net = 0, vat = 0, lines = 0;
      prods.forEach((p) => { const q = qty[p.id] || 0; if (q > 0) { lines++; net += q * p.unit_cost; vat += q * p.unit_cost * p.vat_rate; } });
      return { net, vat, lines };
    }
    function upd() { const x = totals(); const s = sups.find((y) => String(y.id) === sSel.value); totalLbl.textContent = t('poTotal', { n: x.lines, t: f.eur2(x.net + x.vat), d: f.date(D.add(IZ.ctx.asOf, s.lead)) }); }
    sSel.addEventListener('change', () => load(true));
    m.body.appendChild(el('div', { class: 'form', style: { marginBottom: '12px' } }, [IZ.field(t('supplier'), sSel), IZ.field(t('note'), note)]));
    m.body.appendChild(el('p', { class: 'muted small', text: t('poSuggestHint') }));
    m.body.appendChild(linesBox);
    load(true);
    m.foot.appendChild(totalLbl);
    m.foot.appendChild(err);
    m.foot.appendChild(IZ.btn(t('cancel'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(t('createPO'), { kind: 'primary', icon: 'check', onclick: () => {
      const x = totals();
      if (!x.lines) { err.textContent = t('errNoLines'); return; }
      const s = sups.find((y) => String(y.id) === sSel.value);
      const id = IZ.nextId('purchase_orders');
      let pid = IZ.nextId('purchase_items');
      const stmts = [['INSERT INTO purchase_orders (id, supplier_id, ordered_on, expected_on, received_on, status, net, vat, total, note) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [id, s.id, IZ.ctx.asOf, D.add(IZ.ctx.asOf, s.lead), null, 'pending', r2(x.net), r2(x.vat), r2(x.net + x.vat), note.value.trim() || null]]];
      IZ.q('SELECT id, unit_cost, vat_rate FROM products WHERE supplier_id = ?', [s.id]).forEach((p) => {
        const q = qty[p.id] || 0;
        if (q > 0) stmts.push(['INSERT INTO purchase_items (id, po_id, product_id, qty, unit_cost, vat_rate) VALUES (?,?,?,?,?,?)', [pid++, id, p.id, q, p.unit_cost, p.vat_rate]]);
      });
      IZ.write(stmts);
      m.close();
      IZ.toast(t('poCreated', { id, s: s.name }));
      IZ.refresh();
    } }));
  };
  const r2 = (v) => Math.round(v * 100) / 100;
})(window);
