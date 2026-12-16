/* Hive Gestión · Stock: inventory status, product detail, adjustments, edit and new products. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;
  let filt = { cat: 'all', status: 'all' };

  IZ.views.stock = {
    channel: false,
    sub: () => t('stockSub', { d: f.date(IZ.ctx.asOf) }),
    filters: false,
    render(box) {
      const nm = IZ.nm();
      const prods = IZ.productsFull();
      const act = prods.filter((p) => p.active);
      const value = act.reduce((a, p) => a + p.value, 0);
      const units = act.reduce((a, p) => a + Math.max(0, p.stock), 0);
      const cogsDaily = act.reduce((a, p) => a + (p.qty90 / 90) * p.unit_cost, 0);
      const cnt = (s) => act.filter((p) => p.status === s).length;

      box.appendChild(el('div', { class: 'toolbar' }, [
        IZ.btn(t('newProduct'), { kind: 'primary', icon: 'plus', onclick: () => IZ.openProductForm() }),
        IZ.btn(t('newPO'), { icon: 'truck', onclick: () => IZ.openPOForm() }),
        IZ.btn(t('exportCsv'), { icon: 'download', onclick: () => IZ.downloadCSV('izadi-stock.csv', ['SKU', t('product'), t('category'), t('supplier'), t('stock'), t('minStock'), t('unitCost'), t('price'), t('status')], prods.map((p) => [p.sku, p.name, p.category, p.supplier, p.stock, p.min_stock, p.unit_cost, p.price, t('st_' + p.status)])) })
      ]));
      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_stockValue'), f.eur(value), { sub: t('atCost'), icon: 'stock' }),
        IZ.kpi(t('k_units'), f.num(units), { sub: t('activeProductsN', { n: f.num(act.length) }) }),
        IZ.kpi(t('k_coverage'), f.num(cogsDaily ? value / cogsDaily : null) + ' ' + t('days'), { sub: t('coverageHint'), title: t('coverageTitle') }),
        IZ.kpi(t('st_low'), f.num(cnt('low')), { sub: t('lowHint'), icon: 'alert' }),
        IZ.kpi(t('st_out'), f.num(cnt('out')), { sub: t('outHint'), icon: 'x' }),
        IZ.kpi(t('st_over') + ' / ' + t('st_dead').toLowerCase(), f.num(cnt('over') + cnt('dead')), { sub: f.eur(act.filter((p) => p.status === 'over' || p.status === 'dead').reduce((a, p) => a + p.value, 0)) + ' ' + t('immobilised') })
      ]));

      /* Value by category + ABC classification */
      const byCat = {};
      act.forEach((p) => { byCat[p.category] = (byCat[p.category] || 0) + p.value; });
      const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
      const catNode = IZ.charts.node();
      const sorted = act.slice().sort((a, b) => b.net90 - a.net90);
      const tot = sorted.reduce((a, p) => a + p.net90, 0) || 1;
      let acc = 0;
      const abc = { A: { n: 0, v: 0, s: 0 }, B: { n: 0, v: 0, s: 0 }, C: { n: 0, v: 0, s: 0 } };
      sorted.forEach((p) => { acc += p.net90; const k = acc / tot <= 0.8 ? 'A' : acc / tot <= 0.95 ? 'B' : 'C'; p.abc = k; abc[k].n++; abc[k].v += p.value; abc[k].s += p.net90; });
      const abcNode = IZ.charts.node();
      const abcBox = el('div', null, [abcNode, el('div', { class: 'stats', style: { marginTop: '12px' } }, ['A', 'B', 'C'].map((k) => el('div', { class: 'stat' }, [
        el('div', { class: 't', text: t('abc_' + k) }), el('div', { class: 'v', text: t('skusN', { n: abc[k].n }) }),
        el('div', { class: 'small muted', text: f.pct(abc[k].s / tot, 0) + ' ' + t('ofSales') + ' · ' + f.eurK(abc[k].v) + ' ' + t('inStock') })
      ]))), el('p', { class: 'muted small', text: t('abcHint') })]);
      box.appendChild(el('div', { class: 'grid g2' }, [IZ.card(t('stockByCategory'), t('atCost'), catNode), IZ.card(t('abcTitle'), t('abcSub'), abcBox)]));

      /* Product table with filters */
      const cats = IZ.q(`SELECT id, ${nm} AS name FROM categories ORDER BY id`);
      const catSel = IZ.select([['all', t('allCategories')]].concat(cats.map((c) => [String(c.id), c.name])), filt.cat, { 'aria-label': t('category') });
      const stSel = IZ.select([['all', t('allStatus')], ['out', t('st_out')], ['low', t('st_low')], ['over', t('st_over')], ['dead', t('st_dead')], ['ok', t('st_ok')], ['inactive', t('st_inactive')]], filt.status, { 'aria-label': t('status') });
      const applyFilt = () => prods.filter((p) => (filt.cat === 'all' || String(p.category_id) === filt.cat) && (filt.status === 'all' || p.status === filt.status));
      const order = { out: 0, low: 1, dead: 2, over: 3, ok: 4, inactive: 5 };
      prods.forEach((p) => { p.statusOrder = order[p.status]; });
      const table = IZ.table({
        rows: applyFilt(), search: true, searchKeys: ['sku', 'name', 'supplier', 'category'], pageSize: 15, sort: 'status', dir: 'asc',
        tools: [catSel, stSel],
        onRow: (r) => IZ.openProduct(r.id),
        columns: [
          { key: 'sku', label: 'SKU' }, { key: 'name', label: t('product'), wrap: true }, { key: 'category', label: t('category'), wrap: true },
          { key: 'stock', label: t('stock'), num: true, fmt: (v) => f.num(v) }, { key: 'min_stock', label: t('minStock'), num: true },
          { key: 'cover', label: t('coverageDays'), num: true, fmt: (v) => (v == null ? '–' : f.num(Math.min(v, 999))) },
          { key: 'price', label: t('price'), num: true, fmt: (v) => f.eur2(v) }, { key: 'margin', label: t('marginPct'), num: true, fmt: (v) => f.pct(v) },
          { key: 'status', label: t('status'), sortKey: 'statusOrder', fmt: (v) => IZ.stockPill(v) },
          { key: '_act', label: '', sort: false, fmt: (v, r) => el('span', { class: 'toolbar', style: { flexWrap: 'nowrap' } }, [
            IZ.btn(t('adjust'), { sm: true, icon: 'adjust', onclick: () => IZ.openAdjust(r.id) }), IZ.btn('', { sm: true, icon: 'edit', title: t('edit'), onclick: () => IZ.openProductForm(r.id) })]) }
        ]
      });
      catSel.addEventListener('change', () => { filt.cat = catSel.value; table.refresh(applyFilt()); });
      stSel.addEventListener('change', () => { filt.status = stSel.value; table.refresh(applyFilt()); });
      box.appendChild(IZ.card(t('inventory'), t('inventorySub'), table));

      IZ.charts.hbar(catNode, { labels: catRows.map((r) => r[0]), values: catRows.map((r) => r[1]), fmt: f.eur, labelFmt: f.eurK, right: 60 });
      IZ.charts.share(abcNode, { labels: ['A', 'B', 'C'], values: ['A', 'B', 'C'].map((k) => abc[k].v), colors: [IZ.charts.PAL[0], IZ.charts.PAL[1], IZ.charts.PAL[2]], fmt: f.eur });
    }
  };

  /* ---------- Product drawer ---------- */
  IZ.openProduct = function (id) {
    const nm = IZ.nm();
    const p = IZ.productsFull().find((x) => x.id === id);
    if (!p) return;
    const m = IZ.modal(p.name, { drawer: true });
    const from = D.addMonths(D.monthStart(IZ.ctx.asOf), -11);
    const months = IZ.buckets(from, IZ.ctx.asOf, 'month');
    const sales = IZ.q(`SELECT substr(s.day, 1, 7) AS k, SUM(i.qty) AS q FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE i.product_id = ? AND s.day >= ? GROUP BY 1`, [id, from]);
    const sm = {}; sales.forEach((r) => { sm[r.k] = r.q; });
    m.body.appendChild(el('div', { class: 'toolbar', style: { marginBottom: '12px' } }, [
      IZ.stockPill(p.status), p.organic ? IZ.pill('good', t('organic'), 'leaf') : null, p.local_basque ? IZ.pill('info', t('localBasque')) : null,
      el('span', { class: 'muted small', text: p.sku + ' · ' + p.category })
    ]));
    m.body.appendChild(el('div', { class: 'stats' }, [
      [t('stock'), f.num(p.stock)], [t('minStock'), f.num(p.min_stock)], [t('reorderQty'), f.num(p.reorder_qty)], [t('coverageDays'), p.cover == null ? '–' : f.num(p.cover)],
      [t('price'), f.eur2(p.price)], [t('unitCost'), f.eur2(p.unit_cost)], [t('marginPct'), f.pct(p.margin)], [t('units90'), f.num(p.qty90)],
      [t('supplier'), p.supplier], [t('leadTime'), t('daysN', { n: p.lead })], [t('lastSale'), p.last ? f.date(p.last) : '–'], [t('stockValueShort'), f.eur(p.value)]
    ].map((x) => el('div', { class: 'stat' }, [el('div', { class: 't', text: x[0] }), el('div', { class: 'v', text: x[1], style: { fontSize: x[1].length > 16 ? '13px' : '17px' } })]))));
    const chart = IZ.charts.node('short');
    m.body.appendChild(IZ.card(t('unitsSoldMonth'), t('last12m'), chart));
    /* movements: purchases received, adjustments; sales grouped by week */
    const mov = IZ.q(`SELECT day, type, qty, info FROM (
        SELECT po.received_on AS day, 'purchase' AS type, pi.qty AS qty, su.name AS info FROM purchase_items pi JOIN purchase_orders po ON po.id = pi.po_id JOIN suppliers su ON su.id = po.supplier_id WHERE pi.product_id = ? AND po.status = 'received'
        UNION ALL SELECT substr(moved_at, 1, 10), type, qty, reason FROM stock_movements WHERE product_id = ?
        UNION ALL SELECT date(s.day, '-6 days', 'weekday 1'), 'sales', -SUM(i.qty), COUNT(*) FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE i.product_id = ? GROUP BY 1
      ) ORDER BY day DESC LIMIT 60`, [id, id, id]);
    m.body.appendChild(el('div', { style: { height: '14px' } }));
    m.body.appendChild(IZ.card(t('movements'), t('movementsSub'), IZ.table({ rows: mov, pageSize: 10, sort: 'day', columns: [
      { key: 'day', label: t('date'), fmt: (v) => f.date(v) }, { key: 'type', label: t('type'), fmt: (v) => t('mv_' + v) },
      { key: 'qty', label: t('units'), num: true, fmt: (v) => (v > 0 ? '+' : '') + f.num(v) },
      { key: 'info', label: t('detail'), wrap: true, fmt: (v, r) => (r.type === 'sales' ? t('ticketsN', { n: v }) : r.type === 'purchase' ? v : t('reason_' + v) !== 'reason_' + v ? t('reason_' + v) : v) }
    ] })));
    m.foot.appendChild(IZ.btn(t('edit'), { icon: 'edit', onclick: () => { m.close(); IZ.openProductForm(id); } }));
    m.foot.appendChild(IZ.btn(t('orderFromSupplier'), { icon: 'truck', onclick: () => { m.close(); IZ.openPOForm(p.supplier_id, [{ id: p.id, qty: Math.max(p.reorder_qty, p.min_stock - p.stock) }]); } }));
    m.foot.appendChild(IZ.btn(t('adjustStock'), { kind: 'primary', icon: 'adjust', onclick: () => { m.close(); IZ.openAdjust(id); } }));
    IZ.charts.bar(chart, { x: months.map((k) => IZ.f.month(k)), series: [{ name: t('units'), data: months.map((k) => sm[k] || 0) }], fmt: (v) => f.num(v), yFmt: (v) => f.num(v) });
  };

  /* ---------- Stock adjustment ---------- */
  IZ.openAdjust = function (id) {
    const nm = IZ.nm();
    const p = IZ.q1(`SELECT id, sku, ${nm} AS name, stock FROM products WHERE id = ?`, [id]);
    const m = IZ.modal(t('adjustStock') + ' · ' + p.name);
    const type = IZ.select([['count', t('mv_count')], ['waste', t('mv_waste')], ['return', t('mv_return')], ['adjustment', t('mv_adjustment')]], 'count');
    const mode = IZ.select([['set', t('adj_set')], ['delta', t('adj_delta')]], 'set');
    const qty = el('input', { class: 'inp', type: 'number', step: '1', value: String(p.stock) });
    const reason = el('input', { class: 'inp', type: 'text', maxlength: '120', placeholder: t('reasonPh') });
    const preview = el('div', { class: 'muted small' });
    const err = el('div', { class: 'err' });
    const newStock = () => { const v = Math.round(Number(qty.value)); return mode.value === 'set' ? v : p.stock + v; };
    const upd = () => { const n = newStock(); preview.textContent = isNaN(n) ? '' : t('adjPreview', { a: p.stock, b: n, d: (n - p.stock > 0 ? '+' : '') + (n - p.stock) }); };
    type.addEventListener('change', () => { if (type.value === 'waste') { mode.value = 'delta'; qty.value = '-1'; } upd(); });
    mode.addEventListener('change', () => { qty.value = mode.value === 'set' ? String(p.stock) : '0'; upd(); });
    qty.addEventListener('input', upd);
    m.body.appendChild(el('div', { class: 'form' }, [IZ.field(t('type'), type), IZ.field(t('mode'), mode), IZ.field(mode.value === 'set' ? t('units') : t('units'), qty), IZ.field(t('reason'), reason), el('div', { class: 'full' }, preview)]));
    upd();
    m.foot.appendChild(err);
    m.foot.appendChild(IZ.btn(t('cancel'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(t('save'), { kind: 'primary', icon: 'check', onclick: () => {
      const n = newStock();
      if (isNaN(n) || n < 0) { err.textContent = t('errNegative'); return; }
      const d = n - p.stock;
      if (d === 0) { m.close(); return; }
      IZ.write([
        ['INSERT INTO stock_movements (id, moved_at, product_id, type, qty, reason) VALUES (?,?,?,?,?,?)', [IZ.nextId('stock_movements'), IZ.nowStamp(), id, type.value, d, reason.value.trim() || t('mv_' + type.value)]],
        ['UPDATE products SET stock = ? WHERE id = ?', [n, id]]
      ]);
      m.close(); IZ.toast(t('stockUpdated', { p: p.name, n })); IZ.refresh();
    } }));
  };

  /* ---------- New / edit product ---------- */
  IZ.openProductForm = function (id) {
    const nm = IZ.nm();
    const p = id ? IZ.q1('SELECT * FROM products WHERE id = ?', [id]) : { name_es: '', name_en: '', category_id: 1, supplier_id: 1, unit_cost: '', price: '', stock: 0, min_stock: 4, reorder_qty: 12, organic: 1, active: 1 };
    const m = IZ.modal(id ? t('editProduct') + ' · ' + p.sku : t('newProduct'));
    const cats = IZ.q(`SELECT id, ${nm} AS name, vat_rate, code FROM categories ORDER BY id`);
    const sups = IZ.q('SELECT id, name FROM suppliers ORDER BY name');
    const inp = (v, type, attrs) => el('input', Object.assign({ class: 'inp', type: type || 'text', value: v == null ? '' : String(v) }, attrs || {}));
    const fEs = inp(p.name_es, 'text', { maxlength: '90' }), fEn = inp(p.name_en, 'text', { maxlength: '90' });
    const fCat = IZ.select(cats.map((c) => [c.id, c.name + ' · ' + t('vat') + ' ' + f.pct(c.vat_rate, 0)]), p.category_id);
    const fSup = IZ.select(sups.map((s) => [s.id, s.name]), p.supplier_id);
    const fCost = inp(p.unit_cost, 'number', { step: '0.01', min: '0' }), fPrice = inp(p.price, 'number', { step: '0.01', min: '0' });
    const fStock = inp(p.stock, 'number', { step: '1', min: '0', disabled: !!id }), fMin = inp(p.min_stock, 'number', { step: '1', min: '0' }), fRe = inp(p.reorder_qty, 'number', { step: '1', min: '1' });
    const fOrg = IZ.select([['1', t('yes')], ['0', t('no')]], p.organic);
    const fAct = IZ.select([['1', t('active')], ['0', t('st_inactive')]], p.active);
    const marginLbl = el('div', { class: 'muted small full' });
    const err = el('div', { class: 'err' });
    const updM = () => {
      const c = cats.find((x) => String(x.id) === fCat.value);
      const net = Number(fPrice.value) / (1 + c.vat_rate), cost = Number(fCost.value);
      marginLbl.textContent = net > 0 && cost > 0 ? t('marginPreview', { m: f.pct((net - cost) / net), n: f.eur2(net) }) : '';
    };
    [fCost, fPrice, fCat].forEach((x) => x.addEventListener('input', updM));
    m.body.appendChild(el('div', { class: 'form' }, [
      IZ.field(t('nameEs'), fEs), IZ.field(t('nameEn'), fEn), IZ.field(t('category'), fCat), IZ.field(t('supplier'), fSup),
      IZ.field(t('unitCost') + ' (€)', fCost, t('costHint')), IZ.field(t('price') + ' (€)', fPrice, t('priceHint')), marginLbl,
      IZ.field(t('stock'), fStock, id ? t('stockEditHint') : null), IZ.field(t('minStock'), fMin), IZ.field(t('reorderQty'), fRe), IZ.field(t('organic'), fOrg),
      id ? IZ.field(t('status'), fAct) : null
    ]));
    updM();
    m.foot.appendChild(err);
    m.foot.appendChild(IZ.btn(t('cancel'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(t('save'), { kind: 'primary', icon: 'check', onclick: () => {
      const es = fEs.value.trim(), en = fEn.value.trim() || es, cost = Number(fCost.value), price = Number(fPrice.value);
      const min = Math.floor(Number(fMin.value)), re = Math.floor(Number(fRe.value)), stock = Math.floor(Number(fStock.value));
      if (es.length < 3) { err.textContent = t('errName'); return; }
      if (!(cost > 0) || !(price > 0)) { err.textContent = t('errPrice'); return; }
      if (price / (1 + cats.find((x) => String(x.id) === fCat.value).vat_rate) <= cost) { err.textContent = t('errMargin'); return; }
      if (min < 0 || re < 1 || stock < 0 || [min, re, stock].some(isNaN)) { err.textContent = t('errNumbers'); return; }
      const c = cats.find((x) => String(x.id) === fCat.value);
      const local = IZ.val("SELECT local_basque FROM suppliers WHERE id = ?", [Number(fSup.value)]);
      if (id) {
        IZ.write([['UPDATE products SET name_es=?, name_en=?, category_id=?, supplier_id=?, unit_cost=?, price=?, vat_rate=?, min_stock=?, reorder_qty=?, organic=?, local_basque=?, active=? WHERE id=?',
          [es, en, c.id, Number(fSup.value), cost, price, c.vat_rate, min, re, Number(fOrg.value), local, Number(fAct.value), id]]]);
        IZ.toast(t('productSaved', { p: es }));
      } else {
        const nid = IZ.nextId('products');
        const prefix = IZ.val('SELECT substr(sku, 1, 3) FROM products WHERE category_id = ? LIMIT 1', [c.id]) || 'NEW';
        const n = IZ.val('SELECT COUNT(*) FROM products WHERE category_id = ?', [c.id]) + 1;
        let sku = prefix + '-' + String(n).padStart(4, '0');
        while (IZ.val('SELECT COUNT(*) FROM products WHERE sku = ?', [sku])) sku = prefix + '-' + String(Number(sku.slice(4)) + 1).padStart(4, '0');
        IZ.write([['INSERT INTO products (id, sku, name_es, name_en, category_id, supplier_id, unit_cost, price, vat_rate, stock, min_stock, reorder_qty, organic, local_basque, active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)',
          [nid, sku, es, en, c.id, Number(fSup.value), cost, price, c.vat_rate, stock, min, re, Number(fOrg.value), local, IZ.ctx.asOf]]]);
        IZ.toast(t('productCreated', { p: es, s: sku }));
      }
      m.close(); IZ.refresh();
    } }));
  };
})(window);
