/* Hive Gestión · "Pregúntale a tu tienda": the questions the rule engine understands.
 * Each intent: { id, re: [regex on normalized text], ent: {entity: score boost}, needs?: entity, examples: [i18n keys], run(q, A) }.
 * run() fills the answer A: A.text (supports **bold**), A.table, A.chart, A.link, A.actions. Every query goes through A.Q / A.Q1 / A.V
 * so the user can see the exact SQL. Nothing here writes data: actions only open the existing forms. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const D = IZ.date, f = IZ.f, t = IZ.t;
  const add = IZ.askIntent;
  const H = () => IZ.assistant._;
  const nm = () => IZ.nm();
  const ids = (a) => a.join(',');
  const pt = (p) => H().periodText(p);
  const R = () => IZ.RULES;
  const tbl = (columns, rows, onRow) => ({ columns, rows, onRow });
  const col = (label, num) => ({ label, num: !!num });
  const go = (view) => ({ view, label: t('a_goTo', { s: t('nav_' + view) }) });
  const deltaTxt = (cur, prev) => {
    if (prev == null || !prev) return '';
    const d = (cur - prev) / Math.abs(prev);
    return ' ' + t(d >= 0 ? 'a_up' : 'a_down', { d: f.pct(Math.abs(d)) });
  };
  const monthSeries = (A, sqlSum, from, to, extra, params) => {
    const gran = D.diff(from, to) <= 35 ? 'day' : D.diff(from, to) <= 120 ? 'week' : 'month';
    const rows = A.Q(`SELECT ${IZ.bucketExpr(gran, 's.day')} AS k, ${sqlSum} AS v FROM sales s ${extra.join || ''} WHERE s.day BETWEEN ? AND ? ${extra.where || ''} GROUP BY 1`, [from, to].concat(params || []));
    const m = {}; rows.forEach((r) => { m[r.k] = r.v; });
    const keys = IZ.buckets(from, to, gran);
    return { x: keys.map((k) => IZ.bucketLabel(k, gran)), data: keys.map((k) => Math.round((m[k] || 0) * 100) / 100), gran };
  };
  const prodRows = (A, list) => A.Q(`SELECT p.id, p.sku, p.${nm()} AS name, p.stock, p.min_stock, p.unit_cost, p.price, p.supplier_id, su.name AS supplier
      FROM products p JOIN suppliers su ON su.id = p.supplier_id WHERE p.id IN (${ids(list)}) ORDER BY p.stock DESC`);
  /* Label for a product match: the product name, a short list, or "miel (6 productos)" */
  const prodLabel = (A, q) => {
    const list = q.e.products;
    if (list.length === 1) return A.V(`SELECT ${nm()} FROM products WHERE id = ?`, [list[0]]);
    if (list.length <= 3) return listNames(A.Q(`SELECT ${nm()} AS n FROM products WHERE id IN (${ids(list)}) ORDER BY ${nm()}`).map((r) => r.n));
    return (q.e.productWords ? q.e.productWords + ' ' : '') + '(' + t('a_nProducts', { n: list.length }) + ')';
  };
  const nDays = (n) => t('a_nDays', { n: f.num(n), n1: n });
  const listNames = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + t('a_and') + ' ' + a[a.length - 1]);
  const full = () => { const m = {}; IZ.productsFull().forEach((p) => { m[p.id] = p; }); return m; };
  const poAction = (sid, name, preset) => ({ label: t('a_actOrder', { s: IZ.shortName(name) }), icon: 'truck', run: () => IZ.openPOForm(sid, preset) });

  /* ===================== STOCK ===================== */
  add({ id: 'stock_product', needs: 'product', re: [/\b(stock|queda|quedan|existencia|existencias|cuanto tengo|cuantos tengo|cuantas tengo|hay|tengo|left|in stock|have)\b/], ent: { product: 3 },
    examples: ['aq_stock_product'],
    run(q, A) {
      const F = full();
      const rows = prodRows(A, q.e.products.slice(0, 40));
      if (rows.length === 1) {
        const r = rows[0], p = F[r.id];
        A.text = t('a_stock_one', { p: r.name, n: f.num(r.stock), min: f.num(r.min_stock) }) + ' ' +
          (p.cover != null ? t('a_cover', { d: f.num(p.cover) }) : t('a_noSales90')) + ' ' + t('a_status', { s: t('st_' + p.status) }) + '.';
        A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_min'), 1), col(t('a_sold90'), 1), col(t('a_value'), 1), col(t('supplier'))],
          [[r.name, f.num(r.stock), f.num(r.min_stock), f.num(p.qty90), f.eur(r.stock * r.unit_cost), r.supplier]]);
        A.actions.push({ label: t('a_actAdjust'), icon: 'adjust', run: () => IZ.openAdjust(r.id) });
        A.actions.push(poAction(r.supplier_id, r.supplier, p.status === 'low' || p.status === 'out' ? [{ id: r.id, qty: Math.max(p.reorder_qty, p.min_stock - p.stock) }] : null));
        A.actions.push({ label: t('a_actProduct'), icon: 'stock', run: () => IZ.openProduct(r.id) });
      } else {
        const tot = rows.reduce((a, r) => a + r.stock, 0);
        A.text = t('a_stock_many', { n: rows.length, u: f.num(tot) }) + (q.e.products.length > 40 ? ' ' + t('a_first40') : '');
        A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_min'), 1), col(t('status'))],
          rows.map((r) => [r.name, f.num(r.stock), f.num(r.min_stock), t('st_' + F[r.id].status)]), (i) => IZ.openProduct(rows[i].id));
        const low = rows.filter((r) => ['low', 'out'].includes(F[r.id].status));
        if (low.length) A.actions.push(poAction(low[0].supplier_id, low[0].supplier));
      }
      A.link = go('stock');
    } });

  add({ id: 'stock_summary', re: [/\b(stock|inventario|existencias|inventory)\b/], ent: { category: 2, supplier: 2 }, not: [/\b(valor|vale|value|worth|agotad|sin stock|out of stock|reponer|minimo|sobrestock|overstock|parad|sin movimiento|sin ventas)\b/],
    examples: ['aq_stock_cat'],
    run(q, A) {
      const where = q.e.category ? ' AND p.category_id = ' + Number(q.e.category) : q.e.supplier ? ' AND p.supplier_id = ' + Number(q.e.supplier) : '';
      const r = A.Q1(`SELECT COUNT(*) AS n, SUM(p.stock) AS u, SUM(p.stock * p.unit_cost) AS v, SUM(CASE WHEN p.stock <= 0 THEN 1 ELSE 0 END) AS out, SUM(CASE WHEN p.stock > 0 AND p.stock <= p.min_stock THEN 1 ELSE 0 END) AS low FROM products p WHERE p.active = 1 ${where}`);
      const scope = q.e.category ? A.V(`SELECT ${nm()} FROM categories WHERE id = ?`, [q.e.category]) : q.e.supplier ? A.V('SELECT name FROM suppliers WHERE id = ?', [q.e.supplier]) : null;
      A.text = t(scope ? 'a_stock_scope' : 'a_stock_all', { s: scope, n: f.num(r.n), u: f.num(r.u), v: f.eur(r.v), o: f.num(r.out), l: f.num(r.low) });
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, p.stock, p.min_stock, p.stock * p.unit_cost AS v FROM products p WHERE p.active = 1 ${where} ORDER BY v DESC LIMIT 10`);
      A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_min'), 1), col(t('a_value'), 1)], rows.map((x) => [x.name, f.num(x.stock), f.num(x.min_stock), f.eur(x.v)]), (i) => IZ.openProduct(rows[i].id));
      A.tableTitle = t('a_topByValue');
      A.link = go('stock');
    } });

  add({ id: 'stock_out', re: [/\b(agotad[oa]s?|sin stock|se (me |nos )?acab\w*|faltan|out of stock|sold out|run out|ran out)\b/], ent: { category: 1 },
    examples: ['aq_stock_out'],
    run(q, A) {
      const F = full();
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, p.supplier_id, su.name AS supplier, p.min_stock, p.reorder_qty FROM products p JOIN suppliers su ON su.id = p.supplier_id WHERE p.active = 1 AND p.stock <= 0 ${q.e.category ? 'AND p.category_id = ' + Number(q.e.category) : ''} ORDER BY p.${nm()}`);
      if (!rows.length) { A.text = t('a_none_out'); A.link = go('stock'); return; }
      A.text = t('a_out', { n: rows.length });
      A.table = tbl([col(t('product')), col(t('a_sold90'), 1), col(t('supplier'))], rows.map((r) => [r.name, f.num(F[r.id].qty90), r.supplier]), (i) => IZ.openProduct(rows[i].id));
      bySupplierActions(A, rows);
      A.link = go('stock');
    } });

  add({ id: 'stock_low', re: [/\b(reponer|repongo|pedir|pido|bajo (el )?minimo|por debajo del minimo|debajo del minimo|stock bajo|poco stock|reorder|restock|low stock|below minimum|need to order|tengo que comprar|hay que comprar|que compro)\b/], ent: { category: 1, supplier: 2 },
    examples: ['aq_stock_low'],
    run(q, A) {
      const where = (q.e.category ? ' AND p.category_id = ' + Number(q.e.category) : '') + (q.e.supplier ? ' AND p.supplier_id = ' + Number(q.e.supplier) : '');
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, p.stock, p.min_stock, p.reorder_qty, p.supplier_id, su.name AS supplier FROM products p JOIN suppliers su ON su.id = p.supplier_id
        WHERE p.active = 1 AND p.stock <= p.min_stock ${where} ORDER BY (p.stock * 1.0 / MAX(p.min_stock, 1)), p.${nm()}`);
      if (!rows.length) { A.text = t('a_none_low'); A.link = go('stock'); return; }
      const sups = new Set(rows.map((r) => r.supplier_id)).size;
      A.text = sups === 1 ? t('a_low1', { n: rows.length, o: rows.filter((r) => r.stock <= 0).length, s: rows[0].supplier }) : t('a_low', { n: rows.length, o: rows.filter((r) => r.stock <= 0).length, s: sups });
      A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_min'), 1), col(t('a_suggest'), 1), col(t('supplier'))],
        rows.map((r) => [r.name, f.num(r.stock), f.num(r.min_stock), f.num(Math.max(r.reorder_qty, r.min_stock - r.stock)), r.supplier]), (i) => IZ.openProduct(rows[i].id));
      bySupplierActions(A, rows);
      A.link = go('stock');
    } });
  function bySupplierActions(A, rows) {
    const g = {};
    rows.forEach((r) => { (g[r.supplier_id] = g[r.supplier_id] || { name: r.supplier, items: [] }).items.push({ id: r.id, qty: Math.max(r.reorder_qty || 1, (r.min_stock || 0) - (r.stock || 0)) }); });
    Object.keys(g).map(Number).sort((a, b) => g[b].items.length - g[a].items.length).slice(0, 3).forEach((sid) => A.actions.push(poAction(sid, g[sid].name, g[sid].items)));
  }

  add({ id: 'stock_value', re: [/\b(valor|vale|valorado|worth|value)\b.*\b(stock|inventario|existencias|inventory|almacen)\b|\b(stock|inventario|inventory)\b.*\b(valor|vale|value|worth)\b|\bcapital inmovilizado\b/], ent: { category: 2 },
    examples: ['aq_stock_value'],
    run(q, A) {
      const rows = A.Q(`SELECT c.id, c.${nm()} AS cat, SUM(p.stock * p.unit_cost) AS v, SUM(p.stock) AS u FROM products p JOIN categories c ON c.id = p.category_id WHERE p.active = 1 GROUP BY c.id ORDER BY v DESC`);
      const tot = rows.reduce((a, r) => a + r.v, 0);
      if (q.e.category) {
        const r = rows.find((x) => x.id === q.e.category);
        A.text = t('a_value_cat', { c: r.cat, v: f.eur(r.v), u: f.num(r.u), p: f.pct(r.v / tot) });
      } else A.text = t('a_value', { v: f.eur(tot), c: rows[0].cat, cv: f.eur(rows[0].v) });
      A.chart = { type: 'hbar', cfg: { labels: rows.map((r) => r.cat), values: rows.map((r) => Math.round(r.v)), fmt: f.eur, labelFmt: f.eurK } };
      A.link = go('stock');
    } });

  add({ id: 'stock_dead', re: [/\b(sin movimiento|no se mueve|no se mueven|no se venden|no se vende|no vendo|no vendi|sin ventas|parad[oa]s?|muert[oa]s?|dead stock|not selling|no sales|don t sell|dont sell)\b/], ent: { category: 1 },
    examples: ['aq_stock_dead'],
    run(q, A) {
      const rows = IZ.productsFull().filter((p) => p.active && p.status === 'dead' && (!q.e.category || p.category_id === q.e.category)).sort((a, b) => b.value - a.value);
      A.sql.push({ sql: `SELECT p.id, p.${nm()}, p.stock, MAX(s.day) AS last_sale FROM products p LEFT JOIN sale_items i ON i.product_id = p.id LEFT JOIN sales s ON s.id = i.sale_id WHERE p.active = 1 AND p.stock > 0 GROUP BY p.id HAVING last_sale IS NULL OR last_sale < date(?, '-${R().deadDays} days') ORDER BY p.stock * p.unit_cost DESC`, params: [IZ.ctx.asOf] });
      if (!rows.length) { A.text = t('a_none_dead', { d: R().deadDays }); return; }
      A.text = t('a_dead', { n: rows.length, d: R().deadDays, v: f.eur(rows.reduce((a, p) => a + p.value, 0)) });
      A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_value'), 1), col(t('a_lastSale'))], rows.map((p) => [p.name, f.num(p.stock), f.eur(p.value), f.date(p.last)]), (i) => IZ.openProduct(rows[i].id));
      A.link = go('stock');
    } });

  add({ id: 'stock_over', re: [/\b(sobrestock|sobre stock|exceso de stock|demasiado stock|mucho stock|overstock|too much stock|excess stock)\b/],
    examples: ['aq_stock_over'],
    run(q, A) {
      const rows = IZ.productsFull().filter((p) => p.active && p.status === 'over').sort((a, b) => b.value - a.value);
      A.sql.push({ sql: `-- ${t('a_sqlNoteOver', { d: R().overstockDays })}\nSELECT p.id, p.${nm()}, p.stock, SUM(i.qty) / 90.0 AS daily, p.stock / (SUM(i.qty) / 90.0) AS cover_days FROM products p JOIN sale_items i ON i.product_id = p.id JOIN sales s ON s.id = i.sale_id WHERE s.day > date(?, '-90 days') GROUP BY p.id HAVING cover_days > ${R().overstockDays} ORDER BY cover_days DESC`, params: [IZ.ctx.asOf] });
      if (!rows.length) { A.text = t('a_none_over'); return; }
      A.text = t('a_over', { n: rows.length, d: R().overstockDays, v: f.eur(rows.reduce((a, p) => a + p.value, 0)) });
      A.table = tbl([col(t('product')), col(t('a_stock'), 1), col(t('a_coverDays'), 1), col(t('a_value'), 1)], rows.map((p) => [p.name, f.num(p.stock), f.num(p.cover), f.eur(p.value)]), (i) => IZ.openProduct(rows[i].id));
      A.link = go('stock');
    } });

  /* ===================== SALES ===================== */
  add({ id: 'sales', re: [/\b(vendi|vendimos|vendido|vendida|vendio|vendieron|vendo|vende|venta|ventas|facture|facturamos|facturado|facturacion|factura|ingresos|ingrese|recaude|caja|sold|sell|sales|revenue|turnover|takings|made)\b/],
    ent: { product: 2, category: 2, supplier: 2, employee: 2, period: 1, channel: 1 },
    not: [/\b(mas vendid|menos vendid|best selling|top|ranking|que dia|que hora|which day|what day|what time|ticket medio|average ticket|por categoria|que categoria|which category|by category|categorias|dependiente|seller|empleado|quien vende|who sells|por canal|canales|by channel|margen|margin|sell (the )?(most|least|best|worst)|se venden? (mas|menos)|vende (mas|menos)|mas se vende|menos se vende)/],
    examples: ['aq_sales', 'aq_sales_month', 'aq_sales_product'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p), c = A.chanSql('s');
      let join = '', where = c.sql, params = c.p.slice(), what = null, units = false;
      if (q.e.products && q.e.products.length) {
        join = 'JOIN sale_items i ON i.sale_id = s.id'; where += ` AND i.product_id IN (${ids(q.e.products)})`; units = true;
        what = prodLabel(A, q);
      } else if (q.e.category) {
        join = 'JOIN sale_items i ON i.sale_id = s.id JOIN products p ON p.id = i.product_id'; where += ' AND p.category_id = ?'; params.push(q.e.category); units = true;
        what = A.V(`SELECT ${nm()} FROM categories WHERE id = ?`, [q.e.category]);
      } else if (q.e.supplier) {
        join = 'JOIN sale_items i ON i.sale_id = s.id JOIN products p ON p.id = i.product_id'; where += ' AND p.supplier_id = ?'; params.push(q.e.supplier); units = true;
        what = t('a_ofSupplier', { s: A.V('SELECT name FROM suppliers WHERE id = ?', [q.e.supplier]) });
      }
      let emp = null;
      if (q.e.employee && !units) { where += ' AND s.employee_id = ?'; params.push(q.e.employee); emp = A.V("SELECT first_name || ' ' || last_name FROM employees WHERE id = ?", [q.e.employee]); }
      const netExpr = units ? 'SUM(i.qty * i.unit_price / (1 + i.vat_rate))' : 'SUM(s.net)';
      const sel = units ? `${netExpr} AS net, SUM(i.qty) AS u, COUNT(DISTINCT s.id) AS n` : 'SUM(s.net) AS net, SUM(s.total) AS tot, COUNT(*) AS n';
      const cur = A.Q1(`SELECT ${sel} FROM sales s ${join} WHERE s.day BETWEEN ? AND ? ${where}`, [p.from, p.to].concat(params));
      const prev = py ? A.Q1(`SELECT ${sel} FROM sales s ${join} WHERE s.day BETWEEN ? AND ? ${where}`, [py.from, py.to].concat(params)) : null;
      if (!cur.n) { A.text = t('a_noSalesPeriod', { w: what || t('a_youSold'), p: pt(p) + A.chanTxt() }); return; }
      const vs = prev && prev.net ? deltaTxt(cur.net, prev.net) + ' ' + t('a_vsLY') : '';
      if (units) A.text = t('a_sales_units', { w: what, p: pt(p) + A.chanTxt(), u: f.num(cur.u), v: f.eur(cur.net), n: f.num(cur.n) }) + '.' + (vs ? ' ' + t('a_salesVs', { d: vs.trim() }) : '');
      else if (emp) A.text = t('a_salesEmp', { e: emp, p: pt(p) + A.chanTxt(), v: f.eur(cur.net), n: f.num(cur.n), a: f.eur2(cur.tot / cur.n) }) + '.' + (vs ? ' ' + t('a_salesVs', { d: vs.trim() }) : '');
      else A.text = t('a_sales', { w: what ? ' ' + what : '', p: pt(p) + A.chanTxt(), v: f.eur(cur.net), tv: f.eur(cur.tot), n: f.num(cur.n), a: f.eur2(cur.tot / cur.n) }) + '.' + (vs ? ' ' + t('a_salesVs', { d: vs.trim() }) : '');
      if (D.diff(p.from, p.to) >= 1) {
        const ser = monthSeries(A, netExpr, p.from, p.to, { join, where }, params);
        A.chart = { type: 'bar', cfg: { x: ser.x, series: [{ name: t('a_netSales'), data: ser.data }], fmt: f.eur } };
      }
      if (units && !(q.e.products && q.e.products.length === 1)) {
        const rows = A.Q(`SELECT p.id, p.${nm()} AS name, SUM(i.qty) AS u, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v FROM sales s ${join.includes('products p') ? join : join + ' JOIN products p ON p.id = i.product_id'}
          WHERE s.day BETWEEN ? AND ? ${where} GROUP BY p.id ORDER BY v DESC LIMIT 15`, [p.from, p.to].concat(params));
        A.tableTitle = t('a_byProduct');
        A.table = tbl([col(t('product')), col(t('units'), 1), col(t('a_netSales'), 1)], rows.map((r) => [r.name, f.num(r.u), f.eur(r.v)]), (i) => IZ.openProduct(rows[i].id));
      }
      if (q.e.products && q.e.products.length === 1) A.actions.push({ label: t('a_actProduct'), icon: 'stock', run: () => IZ.openProduct(q.e.products[0]) });
      A.actions.push({ label: t('a_actSale'), icon: 'cart', run: () => IZ.openSaleForm() });
      A.link = go('sales');
    } });

  add({ id: 'top_products', re: [/\b(mas vendid[oa]s?|menos vendid[oa]s?|que (mas|menos) se vende|se venden? (mas|menos)|lo que mas|lo que menos|best sell(ing|ers)?|top (\d+ )?(productos|products|ventas)?|most sold|least sold|worst sell(ing|ers)?|sells? (the )?(most|least|best|worst)|(most|least) (sold|popular)|ranking( de)? productos|estrella|productos estrella)\b/, /\b(producto|productos|articulos?|products?|items?)\b.*\b(mas|menos|mejor|peor|top|best|worst|most|least)\b/],
    not: [/\b(margen|margin|categoria|category|dependiente|seller|empleado|employee|which day|que dia|what day|what time|que hora|who sells|quien vende|quien ha vendido)\b/],
    ent: { category: 1, period: 1, channel: 1 },
    examples: ['aq_top', 'aq_bottom'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const worst = /\b(menos|peor|peores|least|worst)\b/.test(q.norm);
      const cat = q.e.category ? ' AND p.category_id = ' + Number(q.e.category) : '';
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, COALESCE(SUM(i.qty), 0) AS u, COALESCE(SUM(i.qty * i.unit_price / (1 + i.vat_rate)), 0) AS v
        FROM products p LEFT JOIN sale_items i ON i.product_id = p.id AND i.sale_id IN (SELECT s.id FROM sales s WHERE s.day BETWEEN ? AND ? ${c.sql})
        WHERE p.active = 1 ${cat} GROUP BY p.id ORDER BY v ${worst ? 'ASC' : 'DESC'} LIMIT 10`, [p.from, p.to].concat(c.p));
      const where2 = pt(p) + A.chanTxt() + (q.e.category ? ' ' + t('a_inCat', { c: A.V(`SELECT ${nm()} FROM categories WHERE id = ?`, [q.e.category]) }) : '');
      const zero = worst ? A.V(`SELECT COUNT(*) FROM products p WHERE p.active = 1 ${cat} AND p.id NOT IN (SELECT i.product_id FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.day BETWEEN ? AND ? ${c.sql})`, [p.from, p.to].concat(c.p)) : 0;
      A.text = zero ? t('a_bottomZero', { n: f.num(zero), p: where2, x: rows[0].name }) : t(worst ? 'a_bottom' : 'a_top', { p: where2, x: rows[0].name, v: f.eur(rows[0].v) }) + '.';
      A.table = tbl(['#', t('product'), t('units'), t('a_netSales')].map((l, i) => col(l, i >= 2)), rows.map((r, i) => [String(i + 1), r.name, f.num(r.u), f.eur(r.v)]), (i) => IZ.openProduct(rows[i].id));
      A.link = go('sales');
    } });

  add({ id: 'top_categories', re: [/\b(por categoria|por categorias|que categoria|categorias? (que )?mas|ventas por categoria|by category|which category|top categor|best categor|categories)\b/],
    ent: { period: 1, channel: 1 },
    examples: ['aq_cats'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const rows = A.Q(`SELECT c.${nm()} AS cat, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v, SUM(i.qty * (i.unit_price / (1 + i.vat_rate) - i.unit_cost)) AS m
        FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id
        WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY c.id ORDER BY v DESC`, [p.from, p.to].concat(c.p));
      if (!rows.length) { A.text = t('a_noData'); return; }
      const tot = rows.reduce((a, r) => a + r.v, 0);
      A.text = t('a_cats', { p: pt(p) + A.chanTxt(), c: rows[0].cat, s: f.pct(rows[0].v / tot) }) + '.';
      A.chart = { type: 'hbar', cfg: { labels: rows.map((r) => r.cat), values: rows.map((r) => Math.round(r.v)), fmt: f.eur, labelFmt: f.eurK, extra: rows.map((r) => t('a_grossMargin') + ' ' + f.pct(r.m / r.v)) } };
      A.link = go('sales');
    } });

  add({ id: 'best_weekday', re: [/\b(que dia|que dias|dia de la semana|dias de la semana|which day|what day|busiest day|best day|weekday)\b/], ent: { channel: 1, period: 1 },
    examples: ['aq_weekday'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const rows = A.Q(`SELECT CAST(strftime('%w', s.day) AS INTEGER) AS wd, COUNT(*) AS n, SUM(s.net) AS v, COUNT(DISTINCT s.day) AS days FROM sales s WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY 1`, [p.from, p.to].concat(c.p));
      const order = [1, 2, 3, 4, 5, 6, 0];
      const by = {}; rows.forEach((r) => { by[r.wd] = r; });
      const avg = order.map((w) => (by[w] ? by[w].v / by[w].days : 0));
      const best = order[avg.indexOf(Math.max(...avg))];
      A.text = t('a_weekday', { d: t('a_wd_' + best), v: f.eur(Math.max(...avg)), p: pt(p) + A.chanTxt() }) + '.';
      A.chart = { type: 'bar', cfg: { x: order.map((w) => t('wd_' + w)), series: [{ name: t('a_avgPerDay'), data: avg.map((v) => Math.round(v)) }], fmt: f.eur } };
      A.link = go('sales');
    } });

  add({ id: 'best_hour', re: [/\b(que hora|que horas|horario|hora punta|horas punta|franja|franjas|what time|which hour|peak hour|busiest hour|rush hour)\b/], ent: { channel: 1, period: 1 },
    examples: ['aq_hour'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const rows = A.Q(`SELECT s.hour AS h, COUNT(*) AS n, SUM(s.net) AS v FROM sales s WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY 1 ORDER BY 1`, [p.from, p.to].concat(c.p));
      const best = rows.reduce((a, r) => (r.n > a.n ? r : a), rows[0]);
      A.text = t('a_hour', { h: String(best.h).padStart(2, '0') + ':00', n: f.num(best.n), p: pt(p) + A.chanTxt() }) + '.';
      A.chart = { type: 'bar', cfg: { x: rows.map((r) => String(r.h).padStart(2, '0') + ':00'), series: [{ name: t('tickets'), data: rows.map((r) => r.n) }], fmt: f.num, yFmt: f.num } };
      A.link = go('sales');
    } });

  add({ id: 'avg_ticket', re: [/\b(ticket medio|ticket promedio|gasto medio|compra media|cuanto gasta|average ticket|average order|basket size|aov)\b/], ent: { channel: 1, period: 1 },
    examples: ['aq_ticket'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p);
      const sql = 'SELECT s.channel AS ch, COUNT(*) AS n, SUM(s.total) AS tot, SUM(s.net) AS net FROM sales s WHERE s.day BETWEEN ? AND ? GROUP BY 1';
      const rows = A.Q(sql, [p.from, p.to]), prows = py ? A.Q(sql, [py.from, py.to]) : [];
      const pick = (rs) => { const x = q.ch ? rs.filter((r) => r.ch === q.ch) : rs; const n = x.reduce((a, r) => a + r.n, 0); return n ? x.reduce((a, r) => a + r.tot, 0) / n : null; };
      const cur = pick(rows), prev = pick(prows);
      A.text = t('a_ticket', { v: f.eur2(cur), p: pt(p) + A.chanTxt() }) + '.' + (prev ? ' ' + t('a_salesVs', { d: deltaTxt(cur, prev).trim() + ' ' + t('a_vsLY') }) : '');
      A.table = tbl([col(t('channel')), col(t('tickets'), 1), col(t('a_avgTicketVat'), 1), col(t('a_avgTicketNet'), 1)], rows.map((r) => [t('ch_' + r.ch), f.num(r.n), f.eur2(r.tot / r.n), f.eur2(r.net / r.n)]));
      A.link = go('sales');
    } });

  add({ id: 'margin', re: [/\b(margen|margenes|rentabilidad|rentable|rentables|margin|margins|profitable|markup)\b/], ent: { product: 2, category: 2, period: 1, channel: 1 },
    not: [/\b(ebitda|beneficio neto|resultado)\b/],
    examples: ['aq_margin', 'aq_lowmargin'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const low = /\b(bajo|baja|bajos|peor|peores|menor|low|lowest|worst|poco)\b/.test(q.norm);
      let filt = '', fp = [], what = null;
      if (q.e.products && q.e.products.length) { filt = ` AND i.product_id IN (${ids(q.e.products)})`; what = prodLabel(A, q); }
      else if (q.e.category) { filt = ' AND p.category_id = ?'; fp = [q.e.category]; what = A.V(`SELECT ${nm()} FROM categories WHERE id = ?`, [q.e.category]); }
      const r = A.Q1(`SELECT SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v, SUM(i.qty * i.unit_cost) AS cost FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id WHERE s.day BETWEEN ? AND ? ${c.sql} ${filt}`, [p.from, p.to].concat(c.p, fp));
      if (!r.v) { A.text = t('a_noData'); return; }
      A.text = t('a_margin', { w: what ? ' ' + t('a_of', { x: what }) : '', p: pt(p) + A.chanTxt(), m: f.pct((r.v - r.cost) / r.v), g: f.eur(r.v - r.cost), v: f.eur(r.v) }) + '.';
      if (!what || low) {
        const rows = A.Q(`SELECT p.id, p.${nm()} AS name, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS v, SUM(i.qty * i.unit_cost) AS cost FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id
          WHERE s.day BETWEEN ? AND ? ${c.sql} ${filt} GROUP BY p.id HAVING v > 100 ORDER BY (v - cost) / v ${low ? 'ASC' : 'DESC'} LIMIT 10`, [p.from, p.to].concat(c.p, fp));
        A.tableTitle = t(low ? 'a_lowMarginList' : 'a_highMarginList');
        A.table = tbl([col(t('product')), col(t('a_netSales'), 1), col(t('a_grossMargin'), 1)], rows.map((x) => [x.name, f.eur(x.v), f.pct((x.v - x.cost) / x.v)]), (i) => IZ.openProduct(rows[i].id));
      }
      A.link = go('sales');
    } });

  add({ id: 'payments', re: [/\b(como pagan|como me pagan|forma de pago|formas de pago|medio de pago|medios de pago|metodo de pago|metodos de pago|efectivo|tarjeta|bizum|paypal|payment method|payment methods|how do (customers|they) pay|cash|card)\b/], ent: { channel: 1, period: 1 },
    examples: ['aq_payments'],
    run(q, A) {
      const p = A.period('90d'), c = A.chanSql('s');
      const rows = A.Q(`SELECT s.payment AS pm, COUNT(*) AS n, SUM(s.total) AS v FROM sales s WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY 1 ORDER BY v DESC`, [p.from, p.to].concat(c.p));
      const tot = rows.reduce((a, r) => a + r.v, 0);
      const asked = ['bizum', 'paypal', 'cash', 'card'].find((m) => new RegExp('\\b' + (m === 'cash' ? '(efectivo|cash|metalico)' : m === 'card' ? '(tarjeta|tarjetas|card|cards)' : m) + '\\b').test(q.norm));
      const r1 = asked && rows.find((r) => r.pm === asked);
      A.text = r1 ? t('a_paymentOne', { m: t('pay_' + asked), s: f.pct(r1.v / tot), n: f.num(r1.n), p: pt(p) + A.chanTxt() }) + '.' : t('a_payments', { m: t('pay_' + rows[0].pm), s: f.pct(rows[0].v / tot), p: pt(p) + A.chanTxt() }) + '.';
      A.table = tbl([col(t('payment')), col(t('tickets'), 1), col(t('a_amountVat'), 1), col('%', 1)], rows.map((r) => [t('pay_' + r.pm), f.num(r.n), f.eur(r.v), f.pct(r.v / tot)]));
      A.link = go('sales');
    } });

  add({ id: 'channel_split', re: [/\bonline\b.*\b(frente|comparado|vs|versus|contra|compared|against)\b/, /\b(online (vs|contra|o|frente a|versus) (tienda|fisica)|tienda (vs|contra|o|frente a|versus) online|por canal|por canales|que canal|canales|online or store|store vs online|online vs store|by channel|which channel|channel split|peso del online|cuanto (es|pesa) (el|lo) online)\b/], ent: { period: 1 },
    examples: ['aq_channel'],
    run(q, A) {
      const p = A.period('12m'), py = H().prevYear(p);
      const sql = 'SELECT s.channel AS ch, COUNT(*) AS n, SUM(s.net) AS v FROM sales s WHERE s.day BETWEEN ? AND ? GROUP BY 1';
      const rows = A.Q(sql, [p.from, p.to]), prows = py ? A.Q(sql, [py.from, py.to]) : [];
      const tot = rows.reduce((a, r) => a + r.v, 0), on = (rows.find((r) => r.ch === 'online') || { v: 0 }).v;
      const ptot = prows.reduce((a, r) => a + r.v, 0), pon = (prows.find((r) => r.ch === 'online') || { v: 0 }).v;
      A.text = t('a_channel', { s: f.pct(on / tot), p: pt(p) }) + (ptot ? ' ' + t('a_channelPrev', { s: f.pct(pon / ptot) }) : '') + '.';
      A.table = tbl([col(t('channel')), col(t('tickets'), 1), col(t('a_netSales'), 1), col('%', 1)], rows.map((r) => [t('ch_' + r.ch), f.num(r.n), f.eur(r.v), f.pct(r.v / tot)]));
      A.link = go('sales');
    } });

  /* ===================== CUSTOMERS ===================== */
  add({ id: 'customers_new', re: [/\b(clientes? nuevos?|nuevos clientes|altas de clientes|new customers?|customers? (we )?(gained|signed up)|captado|captados|captamos)\b/], ent: { period: 1, channel: 1 },
    examples: ['aq_newcust'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p);
      const ch = q.ch ? ' AND signup_channel = ?' : '', cp = q.ch ? [q.ch] : [];
      const n = A.V(`SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ? AND ? ${ch}`, [p.from, p.to].concat(cp));
      const pn = py ? A.V(`SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ? AND ? ${ch}`, [py.from, py.to].concat(cp)) : null;
      A.text = t('a_newcust', { n: f.num(n), p: pt(p) + A.chanTxt() }) + '.' + (pn ? ' ' + t('a_salesVs', { d: deltaTxt(n, pn).trim() + ' ' + t('a_vsLY') }) : '');
      if (D.diff(p.from, p.to) > 60) {
        const rows = A.Q(`SELECT substr(created_at, 1, 7) AS k, COUNT(*) AS n FROM customers WHERE created_at BETWEEN ? AND ? ${ch} GROUP BY 1 ORDER BY 1`, [p.from, p.to].concat(cp));
        A.chart = { type: 'bar', cfg: { x: rows.map((r) => f.month(r.k)), series: [{ name: t('a_newCustomers'), data: rows.map((r) => r.n) }], fmt: f.num, yFmt: f.num } };
      }
      A.link = go('customers');
    } });

  add({ id: 'customers_top', re: [/\b(mejores clientes|clientes? (que )?mas (compran|gastan|me compran)|top clientes|clientes top|clientes? vip|best customers?|top customers?|biggest customers?|who buys (the )?most)\b/], ent: { period: 1, channel: 1 },
    examples: ['aq_topcust'],
    run(q, A) {
      const p = A.period('12m'), c = A.chanSql('s');
      const rows = A.Q(`SELECT cu.id, cu.first_name || ' ' || cu.last_name AS name, cu.city, COUNT(*) AS n, SUM(s.net) AS v, MAX(s.day) AS last FROM sales s JOIN customers cu ON cu.id = s.customer_id
        WHERE s.day BETWEEN ? AND ? ${c.sql} GROUP BY cu.id ORDER BY v DESC LIMIT 10`, [p.from, p.to].concat(c.p));
      A.text = t('a_topcust', { c: rows[0].name, v: f.eur(rows[0].v), n: f.num(rows[0].n), p: pt(p) + A.chanTxt() }) + '.';
      A.table = tbl([col(t('customer')), col(t('city')), col(t('orders'), 1), col(t('a_netSales'), 1), col(t('lastPurchase'))], rows.map((r) => [r.name, r.city, f.num(r.n), f.eur(r.v), f.date(r.last)]), (i) => IZ.openCustomer(rows[i].id));
      A.link = go('customers');
    } });

  add({ id: 'customers_risk', re: [/\b(en riesgo|riesgo de (abandono|perder)|dejaron de comprar|dejado de comprar|ya no compran|no vuelven|perdidos|abandono|at risk|churn|stopped buying|lapsed|lost customers?)\b/],
    examples: ['aq_risk'],
    run(q, A) {
      const rf = IZ.rfm().filter((r) => r.seg === 'at_risk').sort((a, b) => b.money - a.money);
      A.sql.push({ sql: `SELECT customer_id, COUNT(*) AS orders, SUM(net) AS money, MAX(day) AS last FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id HAVING orders >= 3 AND julianday(?) - julianday(last) BETWEEN 61 AND 180 ORDER BY money DESC`, params: [IZ.ctx.asOf] });
      const top = rf.slice(0, 10), names = top.length ? A.Q(`SELECT id, first_name || ' ' || last_name AS name, email FROM customers WHERE id IN (${ids(top.map((r) => r.id))})`) : [];
      const nmap = {}; names.forEach((r) => { nmap[r.id] = r; });
      A.text = t('a_risk', { n: f.num(rf.length), v: f.eur(rf.reduce((a, r) => a + r.money, 0)) });
      A.table = tbl([col(t('customer')), col(t('orders'), 1), col(t('historicNet'), 1), col(t('lastPurchase'))], top.map((r) => [nmap[r.id].name, f.num(r.freq), f.eur(r.money), f.date(r.last)]), (i) => IZ.openCustomer(top[i].id));
      A.link = go('customers');
    } });

  add({ id: 'customers_count', re: [/\b(cuantos clientes|numero de clientes|clientes (activos|tengo|hay)|segmentos?|segmentacion|rfm|how many customers|customer segments?|active customers)\b/],
    examples: ['aq_custcount'],
    run(q, A) {
      const rf = IZ.rfm();
      A.sql.push({ sql: 'SELECT customer_id, COUNT(*) AS freq, SUM(net) AS money, MAX(day) AS last, MIN(day) AS first FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id', params: [] });
      const by = {}; IZ.SEGMENTS.forEach((s) => { by[s] = 0; }); rf.forEach((r) => { by[r.seg]++; });
      const active = rf.filter((r) => D.diff(r.last, IZ.ctx.asOf) <= 180).length;
      A.text = t('a_custcount', { n: f.num(rf.length), a: f.num(active) });
      A.chart = { type: 'hbar', cfg: { labels: IZ.SEGMENTS.map((s) => t('seg_' + s)), values: IZ.SEGMENTS.map((s) => by[s]), fmt: f.num, labelFmt: f.num } };
      A.link = go('customers');
    } });

  add({ id: 'customer_lookup', re: [/\b(cliente|clienta|customer)\b/], not: [/\b(clientes|customers|nuevos|mejores|riesgo|cuantos)\b/],
    examples: ['aq_cust'],
    run(q, A) {
      const ws = q.e.customerWords.filter((w) => !['cliente', 'clienta', 'customer', 'compro', 'compra', 'compras', 'ha', 'comprado', 'gasto', 'quien', 'es', 'bought'].includes(w));
      if (!ws.length) { A.ok = false; A.text = t('a_custWho'); A.link = go('customers'); return; }
      const cond = ws.slice(0, 3).map(() => "(lower(first_name || ' ' || last_name) LIKE ? OR lower(email) LIKE ?)").join(' AND ');
      const params = []; ws.slice(0, 3).forEach((w) => { params.push('%' + w + '%', '%' + w + '%'); });
      const rows = A.Q(`SELECT c.id, c.first_name || ' ' || c.last_name AS name, c.city, (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id) AS n, (SELECT SUM(net) FROM sales s WHERE s.customer_id = c.id) AS v,
        (SELECT MAX(day) FROM sales s WHERE s.customer_id = c.id) AS last FROM customers c WHERE ${cond} ORDER BY v DESC LIMIT 10`, params);
      if (!rows.length) { A.ok = false; A.text = t('a_custNone', { w: ws.join(' ') }); A.link = go('customers'); return; }
      const r = rows[0];
      A.text = rows.length === 1 ? t('a_cust', { c: r.name, city: r.city, n: f.num(r.n), v: f.eur(r.v || 0), l: f.date(r.last) }) : t('a_custMany', { n: rows.length });
      A.table = tbl([col(t('customer')), col(t('city')), col(t('orders'), 1), col(t('historicNet'), 1), col(t('lastPurchase'))], rows.map((x) => [x.name, x.city, f.num(x.n), f.eur(x.v || 0), f.date(x.last)]), (i) => IZ.openCustomer(rows[i].id));
      A.actions.push({ label: t('a_actCustomer'), icon: 'customers', run: () => IZ.openCustomer(r.id) });
      A.link = go('customers');
    } });

  /* ===================== SUPPLIERS & PURCHASES ===================== */
  add({ id: 'product_supplier', needs: 'product', re: [/\b(quien me (lo |la |los |las )?(vende|trae|suministra|provee)|proveedor|proveedores|quien (lo|la) trae|who supplies|supplier of|who sells me|where do i buy)\b/], ent: { product: 3 },
    examples: ['aq_whosupplies'],
    run(q, A) {
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, su.id AS sid, su.name AS supplier, su.lead_time_days AS lead, su.city FROM products p JOIN suppliers su ON su.id = p.supplier_id WHERE p.id IN (${ids(q.e.products.slice(0, 20))})`);
      const s1 = rows[0];
      A.text = new Set(rows.map((r) => r.sid)).size === 1 ? t('a_whosupplies', { p: prodLabel(A, q), s: s1.supplier, c: s1.city, d: nDays(s1.lead) }) : t('a_whosuppliesMany', { n: new Set(rows.map((r) => r.sid)).size, p: prodLabel(A, q) });
      A.table = tbl([col(t('product')), col(t('supplier')), col(t('a_leadDays'), 1)], rows.map((r) => [r.name, r.supplier, f.num(r.lead)]));
      A.actions.push(poAction(s1.sid, s1.supplier));
      A.actions.push({ label: t('a_actSupplier'), icon: 'suppliers', run: () => IZ.openSupplier(s1.sid) });
      A.link = go('suppliers');
    } });

  add({ id: 'supplier_info', needs: 'supplier', re: [/\b(proveedor|compre|compramos|le compre|le compro|comprado|pedidos? a|bought from|purchased from|buy from|buying from|did i buy|supplier|orders? (to|from))\b/], ent: { supplier: 3, period: 1 },
    examples: ['aq_supplier'],
    run(q, A) {
      const p = A.period('12m'), sid = q.e.supplier;
      const s = A.Q1('SELECT id, name, city, province, lead_time_days AS lead, payment_terms_days AS terms FROM suppliers WHERE id = ?', [sid]);
      const r = A.Q1(`SELECT COUNT(*) AS n, COALESCE(SUM(net), 0) AS v, SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END) AS rec, SUM(CASE WHEN status = 'received' AND received_on <= expected_on THEN 1 ELSE 0 END) AS ok,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pend FROM purchase_orders WHERE supplier_id = ? AND status != 'cancelled' AND ordered_on BETWEEN ? AND ?`, [sid, p.from, p.to]);
      A.text = t('a_supplier', { s: s.name, p: pt(p), v: f.eur(r.v), n: f.num(r.n), ot: r.rec ? f.pct(r.ok / r.rec, 0) : '–', d: nDays(s.lead), pend: f.num(r.pend) });
      const rows = A.Q(`SELECT p.id, p.${nm()} AS name, SUM(pi.qty) AS u, SUM(pi.qty * pi.unit_cost) AS v FROM purchase_items pi JOIN purchase_orders po ON po.id = pi.po_id JOIN products p ON p.id = pi.product_id
        WHERE po.supplier_id = ? AND po.status != 'cancelled' AND po.ordered_on BETWEEN ? AND ? GROUP BY p.id ORDER BY v DESC LIMIT 10`, [sid, p.from, p.to]);
      A.tableTitle = t('a_whatBought');
      A.table = tbl([col(t('product')), col(t('units'), 1), col(t('a_purchasedNet'), 1)], rows.map((x) => [x.name, f.num(x.u), f.eur(x.v)]), (i) => IZ.openProduct(rows[i].id));
      A.actions.push(poAction(sid, s.name));
      A.actions.push({ label: t('a_actSupplier'), icon: 'suppliers', run: () => IZ.openSupplier(sid) });
      A.link = go('suppliers');
    } });

  add({ id: 'suppliers_late', re: [/\b(llegan tarde|llega tarde|entregan tarde|retrasos?|retrasad[oa]s?|puntual|puntuales|puntualidad|incumpl|late (deliveries|suppliers)|deliver late|on time|punctual|delays?)\b/], not: [/\bpedidos? (pendientes|abiertos)\b/],
    examples: ['aq_late'],
    run(q, A) {
      const p = A.period('12m');
      const rows = IZ.supplierStats(p.from, p.to).filter((s) => s.received >= 3).sort((a, b) => a.onTime - b.onTime);
      A.sql.push({ sql: `SELECT su.name, COUNT(*) AS received, AVG(po.received_on <= po.expected_on) AS on_time FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id WHERE po.status = 'received' AND po.ordered_on BETWEEN ? AND ? GROUP BY su.id HAVING received >= 3 ORDER BY on_time`, params: [p.from, p.to] });
      const bad = rows.filter((s) => s.onTime < R().onTimeMin);
      A.text = bad.length ? t('a_late', { n: bad.length, m: f.pct(R().onTimeMin, 0), s: bad[0].name, ot: f.pct(bad[0].onTime, 0), p: pt(p) }) : t('a_none_late', { m: f.pct(R().onTimeMin, 0), p: pt(p) });
      const top = rows.slice(0, 10);
      A.table = tbl([col(t('supplier')), col(t('a_received'), 1), col(t('a_onTime'), 1), col(t('a_realLead'), 1)], top.map((s) => [s.name, f.num(s.received), f.pct(s.onTime, 0), f.num(s.real_lead, 1)]), (i) => IZ.openSupplier(top[i].id));
      A.link = go('suppliers');
    } });

  add({ id: 'po_pending', re: [/\bpedidos?\b.*\b(pendientes?|abiertos?|en camino|sin recibir|por recibir|retrasados?)\b/, /\borders?\b.*\b(pending|open|outstanding|on the way)\b/, /\b(pending|open|outstanding)\b.*\borders?\b/, /\b(pedidos? (pendientes?|abiertos?|en camino|sin recibir|por recibir|retrasados?)|que (me )?(tiene que llegar|llega|falta llegar)|pending (purchase )?orders?|open (purchase )?orders?|orders? (on the way|to receive|overdue))\b/], ent: { supplier: 1 },
    examples: ['aq_pending'],
    run(q, A) {
      const w = q.e.supplier ? ' AND po.supplier_id = ' + Number(q.e.supplier) : '';
      const rows = A.Q(`SELECT po.id, su.name AS supplier, po.ordered_on, po.expected_on, po.total FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id WHERE po.status = 'pending' ${w} ORDER BY po.expected_on`);
      if (!rows.length) { A.text = t('a_none_pending'); A.link = go('suppliers'); return; }
      const late = rows.filter((r) => r.expected_on < IZ.ctx.asOf);
      A.text = t('a_pending', { n: rows.length, v: f.eur(rows.reduce((a, r) => a + r.total, 0)) }) + (late.length ? ' ' + t('a_pendLate', { n: late.length }) : '');
      A.table = tbl([col(t('a_order')), col(t('supplier')), col(t('a_expected')), col(t('total'), 1)], rows.map((r) => ['PO-' + r.id + (r.expected_on < IZ.ctx.asOf ? ' ⚠' : ''), r.supplier, f.date(r.expected_on), f.eur2(r.total)]), (i) => IZ.openPO(rows[i].id));
      A.link = go('suppliers');
    } });

  add({ id: 'purchases_total', re: [/\b(cuanto (le )?(compre|compramos|gaste en compras|he comprado)|compras (totales|del|de este|del mes|del ano)|total (de )?compras|how much did (i|we) (buy|purchase)|purchases|purchasing|spent on stock)\b/], ent: { supplier: 2, period: 1 },
    examples: ['aq_purchases'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p);
      const w = q.e.supplier ? ' AND po.supplier_id = ' + Number(q.e.supplier) : '';
      const sql = `SELECT COUNT(*) AS n, COALESCE(SUM(po.net), 0) AS v FROM purchase_orders po WHERE po.status = 'received' AND po.received_on BETWEEN ? AND ? ${w}`;
      const r = A.Q1(sql, [p.from, p.to]), pr = py ? A.Q1(sql, [py.from, py.to]) : null;
      A.text = t('a_purchases', { p: pt(p), v: f.eur(r.v), n: f.num(r.n) }) + (pr && pr.v ? ' ' + t('a_salesVs', { d: deltaTxt(r.v, pr.v).trim() + ' ' + t('a_vsLY') }) : '');
      const rows = A.Q(`SELECT su.id, su.name, SUM(po.net) AS v FROM purchase_orders po JOIN suppliers su ON su.id = po.supplier_id WHERE po.status = 'received' AND po.received_on BETWEEN ? AND ? ${w} GROUP BY su.id ORDER BY v DESC LIMIT 8`, [p.from, p.to]);
      if (rows.length > 1) A.chart = { type: 'hbar', cfg: { labels: rows.map((x) => IZ.shortName(x.name)), values: rows.map((x) => Math.round(x.v)), fmt: f.eur, labelFmt: f.eurK } };
      A.link = go('suppliers');
    } });

  /* ===================== MARKETING ===================== */
  add({ id: 'campaigns', re: [/\b(campana|campanas|roas|promocion|promociones|anuncio|anuncios|publicidad|campaign|campaigns|ads|advertising|promo)\b/], ent: { period: 1 },
    not: [/\b(cuanto (gaste|invertimos|invierto|gasto)|inversion|how much did (i|we) spend|spend on)\b/],
    examples: ['aq_campaigns'],
    run(q, A) {
      const p = A.period('12m');
      const rows = IZ.campaignStats(p.from, p.to).filter((r) => r.spend > 0).sort((a, b) => b.roas - a.roas);
      A.sql.push({ sql: `SELECT ca.${nm()}, ca.channel, ca.spend, SUM(s.total) AS revenue, SUM(s.total) / ca.spend AS roas FROM campaigns ca LEFT JOIN sales s ON s.campaign_id = ca.id WHERE ca.start_date BETWEEN ? AND ? AND ca.spend > 0 GROUP BY ca.id ORDER BY roas DESC`, params: [p.from, p.to] });
      if (!rows.length) { A.text = t('a_noData'); return; }
      const worst = /\b(peor|peores|menos|worst|least|no funciona|fallaron|perdi)\b/.test(q.norm);
      const list = worst ? rows.slice().reverse() : rows;
      const x = list[0];
      A.text = t(worst ? 'a_campWorst' : 'a_campBest', { c: x.name, r: f.num(x.roas, 1), s: f.eur(x.spend), v: f.eur(x.revenue), p: pt(p) }) + ' ' + t('a_campCount', { n: rows.length, l: rows.filter((r) => r.roas < R().roasLow).length, m: R().roasLow });
      const top = list.slice(0, 10);
      A.table = tbl([col(t('campaign')), col(t('channel')), col(t('a_spend'), 1), col(t('a_revenueVat'), 1), col('ROAS', 1)], top.map((r) => [r.name, t('mk_' + r.channel), f.eur(r.spend), f.eur(r.revenue), '×' + f.num(r.roas, 1)]));
      A.link = go('marketing');
    } });

  add({ id: 'marketing_spend', re: [/\b(cuanto (gaste|gastamos|invierto|invertimos|invertido|gastado)( en)? (marketing|publicidad|anuncios|campanas|redes)|inversion (en )?(marketing|publicidad)|gasto (en|de) marketing|marketing (spend|budget)|how much did (i|we) spend on (marketing|ads|advertising)|ad spend)\b/], ent: { period: 1 },
    examples: ['aq_mkspend'],
    run(q, A) {
      const p = A.period('12m');
      const rows = A.Q('SELECT channel, SUM(spend) AS s, COUNT(*) AS n FROM campaigns WHERE start_date BETWEEN ? AND ? GROUP BY 1 ORDER BY s DESC', [p.from, p.to]);
      const tot = rows.reduce((a, r) => a + r.s, 0);
      const sales = A.V('SELECT SUM(total) FROM sales WHERE campaign_id IS NOT NULL AND day BETWEEN ? AND ?', [p.from, p.to]);
      A.text = t('a_mkspend', { v: f.eur(tot), n: f.num(rows.reduce((a, r) => a + r.n, 0)), p: pt(p), r: tot ? f.num(sales / tot, 1) : '–' });
      A.chart = { type: 'hbar', cfg: { labels: rows.map((r) => t('mk_' + r.channel)), values: rows.map((r) => Math.round(r.s)), fmt: f.eur, labelFmt: f.eurK } };
      A.link = go('marketing');
    } });

  add({ id: 'web_traffic', re: [/\b(visitas|trafico|sesiones|visitantes|web traffic|traffic|visits|sessions|visitors)\b/], ent: { period: 1 },
    examples: ['aq_traffic'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p);
      const rows = A.Q('SELECT source, SUM(sessions) AS n FROM web_traffic WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY n DESC', [p.from, p.to]);
      const tot = rows.reduce((a, r) => a + r.n, 0);
      const prev = py ? A.V('SELECT SUM(sessions) FROM web_traffic WHERE day BETWEEN ? AND ?', [py.from, py.to]) : null;
      const orders = A.V("SELECT COUNT(*) FROM sales WHERE channel = 'online' AND day BETWEEN ? AND ?", [p.from, p.to]);
      A.text = t('a_traffic', { n: f.num(tot), p: pt(p), s: t('src_' + rows[0].source), c: f.pct(orders / tot) }) + (prev ? ' ' + t('a_salesVs', { d: deltaTxt(tot, prev).trim() + ' ' + t('a_vsLY') }) : '');
      A.chart = { type: 'hbar', cfg: { labels: rows.map((r) => t('src_' + r.source)), values: rows.map((r) => r.n), fmt: f.num, labelFmt: f.numK } };
      A.link = go('marketing');
    } });

  /* ===================== TEAM ===================== */
  add({ id: 'sellers', re: [/\b(quien vende mas|quien (ha )?vendido mas|mejor (vendedor|vendedora|dependiente)|ranking (de )?(vendedores|dependientes|empleados)|ventas por (dependiente|empleado|vendedor)|dependientes|vendedores|who sells (the )?most|best seller among|top sellers?|sales by (employee|seller|staff))\b/], ent: { period: 1 },
    not: [/\b(producto|productos|product|products)\b/],
    examples: ['aq_sellers'],
    run(q, A) {
      const p = A.period('90d');
      const rows = A.Q(`SELECT e.id, e.first_name || ' ' || e.last_name AS name, e.weekly_hours AS h, COUNT(*) AS n, SUM(s.net) AS v FROM sales s JOIN employees e ON e.id = s.employee_id
        WHERE s.channel = 'store' AND s.day BETWEEN ? AND ? GROUP BY e.id ORDER BY v DESC`, [p.from, p.to]);
      if (!rows.length) { A.text = t('a_noData'); return; }
      A.text = t('a_sellers', { e: rows[0].name, v: f.eur(rows[0].v), n: f.num(rows[0].n), p: pt(p) });
      A.table = tbl([col(t('employee')), col(t('hoursWeek'), 1), col(t('tickets'), 1), col(t('a_netSales'), 1), col(t('a_perHour'), 1)],
        rows.map((r) => [r.name, f.num(r.h), f.num(r.n), f.eur(r.v), f.eur(r.v / (r.h * D.diff(p.from, p.to) / 7 || 1))]));
      A.note = t('a_sellersNote');
      A.link = go('team');
    } });

  add({ id: 'employee_info', needs: 'employee', re: [/\b(empleado|empleada|trabaja|cuanto cobra|sueldo|contrato|antiguedad|employee|works|salary|contract)\b/], ent: { employee: 3 },
    examples: ['aq_employee'],
    run(q, A) {
      const e = A.Q1(`SELECT id, first_name || ' ' || last_name AS name, role_${IZ.lang === 'en' ? 'en' : 'es'} AS role, hire_date, end_date, contract, weekly_hours AS h, gross_salary_year AS sal, sells_in_store FROM employees WHERE id = ?`, [q.e.employee]);
      const ab = A.Q("SELECT type, start_date, end_date, days FROM absences WHERE employee_id = ? AND end_date >= ? ORDER BY start_date LIMIT 3", [e.id, IZ.ctx.asOf]);
      const yrs = D.diff(e.hire_date, e.end_date || IZ.ctx.asOf) / 365.25;
      A.text = t(e.end_date ? 'a_empFormer' : 'a_emp', { e: e.name, r: e.role, y: f.num(yrs, 1), h: e.h, s: f.eur(e.sal), d: f.date(e.end_date) });
      if (e.sells_in_store) {
        const p = A.period('90d');
        const r = A.Q1("SELECT COUNT(*) AS n, SUM(net) AS v FROM sales WHERE employee_id = ? AND day BETWEEN ? AND ?", [e.id, p.from, p.to]);
        A.text += ' ' + t('a_empSales', { n: f.num(r.n), v: f.eur(r.v || 0), p: pt(p) });
      }
      if (ab.length) A.table = tbl([col(t('type')), col(t('from')), col(t('to')), col(t('days'), 1)], ab.map((x) => [t('abs_' + x.type), f.date(x.start_date), f.date(x.end_date), f.num(x.days)]));
      if (ab.length) A.tableTitle = t('a_nextAbsences');
      A.link = go('team');
    } });

  add({ id: 'absences', re: [/\b(vacaciones|ausencias?|ausente|ausentes|de baja|bajas|libra|libran|quien (falta|no viene|esta fuera)|holidays?|absences?|off work|on leave|who is (off|out))\b/],
    examples: ['aq_absences'],
    run(q, A) {
      const to = D.add(IZ.ctx.asOf, 60);
      const rows = A.Q(`SELECT e.first_name || ' ' || e.last_name AS name, a.type, a.start_date, a.end_date, a.days FROM absences a JOIN employees e ON e.id = a.employee_id WHERE a.end_date >= ? AND a.start_date <= ? ORDER BY a.start_date`, [IZ.ctx.asOf, to]);
      const now = rows.filter((r) => r.start_date <= IZ.ctx.asOf);
      A.text = rows.length ? t('a_absences', { n: rows.length, now: now.length ? t('a_absNow', { n: now.length, e: listNames(now.map((r) => r.name)) }) : t('a_absNoneNow') }) : t('a_none_abs');
      if (rows.length) A.table = tbl([col(t('employee')), col(t('type')), col(t('from')), col(t('to')), col(t('days'), 1)], rows.map((r) => [r.name, t('abs_' + r.type), f.date(r.start_date), f.date(r.end_date), f.num(r.days)]));
      A.link = go('team');
    } });

  add({ id: 'staff_cost', re: [/\b(cuesta|cuestan|coste|costo|cost|costs)\b.*\b(personal|empleados|plantilla|equipo|staff|employees|team)\b/, /\b(coste (de )?personal|costes de personal|coste laboral|nominas?|seguridad social|plantilla|cuantos empleados|staff cost|payroll|labour cost|labor cost|headcount|how many employees)\b/], ent: { period: 1 },
    examples: ['aq_staffcost'],
    run(q, A) {
      const p = A.period('12m');
      const r = A.Q1("SELECT SUM(CASE WHEN category = 'payroll' THEN net ELSE 0 END) AS pay, SUM(CASE WHEN category = 'social_security' THEN net ELSE 0 END) AS ss FROM expenses WHERE day BETWEEN ? AND ?", [p.from, p.to]);
      const sales = A.V('SELECT SUM(net) FROM sales WHERE day BETWEEN ? AND ?', [p.from, p.to]);
      const n = A.V('SELECT COUNT(*) FROM employees WHERE end_date IS NULL OR end_date >= ?', [IZ.ctx.asOf]);
      const tot = (r.pay || 0) + (r.ss || 0);
      A.text = t('a_staffcost', { n: f.num(n), v: f.eur(tot), pay: f.eur(r.pay || 0), ss: f.eur(r.ss || 0), s: f.pct(tot / sales), m: f.pct(R().staffCostMax, 0), p: pt(p) });
      A.link = go('team');
    } });

  /* ===================== FINANCE ===================== */
  add({ id: 'profit', re: [/\b(beneficio|beneficios|ganancia|ganancias|gane|ganamos|ebitda|resultado|resultados|cuenta de resultados|rentabilidad del negocio|punto de equilibrio|perdidas|profit|profits|earnings|bottom line|p l|pnl|break even|breakeven)\b/], ent: { period: 1 },
    examples: ['aq_profit'],
    run(q, A) {
      const p = A.period('ytd'), py = H().prevYear(p);
      const P = IZ.pnl(p.from, p.to);
      A.sql.push({ sql: 'SELECT SUM(net) AS net, SUM(cost) AS cogs FROM sales WHERE day BETWEEN ? AND ?', params: [p.from, p.to] }, { sql: 'SELECT category, SUM(net) FROM expenses WHERE day BETWEEN ? AND ? GROUP BY 1', params: [p.from, p.to] });
      const PP = py ? IZ.pnl(py.from, py.to) : null;
      const gm = P.net ? P.gross / P.net : 0;
      A.text = t('a_profit', { p: pt(p), e: f.eur(P.ebitda), m: f.pct(P.net ? P.ebitda / P.net : null), v: f.eur(P.net), g: f.eur(P.gross) }) + (PP && PP.ebitda ? ' ' + t('a_profitPrev', { e: f.eur(PP.ebitda) }) : '') +
        (gm > 0 ? ' ' + t('a_breakeven', { b: f.eur(P.opex / gm) }) : '');
      A.table = tbl([col(t('a_line')), col(t('a_amount'), 1)], [[t('netSales'), f.eur(P.net)], [t('pl_cogs'), '−' + f.eur(P.cogs)], [t('pl_gross'), f.eur(P.gross)], [t('a_opex'), '−' + f.eur(P.opex)], ['EBITDA', f.eur(P.ebitda)]]);
      A.note = t('a_profitNote');
      A.link = go('finance');
    } });

  add({ id: 'expenses', re: [/\b(gastos?|gaste|gastamos|en que gasto|costes fijos|alquiler|suministros|luz|expenses|costs|spending|overheads|rent|utilities|spend (the )?most|what do (i|we) spend)\b/], ent: { period: 1 },
    not: [/\b(marketing|publicidad|anuncios|campanas|personal|nomina|nominas|medio|ticket)\b/],
    examples: ['aq_expenses'],
    run(q, A) {
      const p = A.period('30d'), py = H().prevYear(p);
      const rows = A.Q('SELECT category AS c, SUM(net) AS v FROM expenses WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY v DESC', [p.from, p.to]);
      if (!rows.length) { A.text = t('a_noExpenses', { p: pt(p) }); return; }
      const tot = rows.reduce((a, r) => a + r.v, 0);
      const prev = py ? A.V('SELECT SUM(net) FROM expenses WHERE day BETWEEN ? AND ?', [py.from, py.to]) : null;
      A.text = t('a_expenses', { v: f.eur(tot), p: pt(p), c: t('ex_' + rows[0].c), cv: f.eur(rows[0].v) }) + (prev ? ' ' + t('a_salesVs', { d: deltaTxt(tot, prev).trim() + ' ' + t('a_vsLY') }) : '');
      A.chart = { type: 'hbar', cfg: { labels: rows.map((r) => t('ex_' + r.c)), values: rows.map((r) => Math.round(r.v)), fmt: f.eur, labelFmt: f.eurK } };
      A.note = t('a_expensesNote');
      A.link = go('finance');
    } });

  add({ id: 'vat', re: [/\b(iva|impuestos?|modelo 303|hacienda|vat|tax|taxes)\b/], ent: { period: 1 },
    examples: ['aq_vat'],
    run(q, A) {
      const asOf = IZ.ctx.asOf, M = Number(asOf.slice(5, 7)), Y = Number(asOf.slice(0, 4));
      const qq = q.p && q.p.kind === 'quarter' ? q.p : { from: Y + '-' + String(Math.floor((M - 1) / 3) * 3 + 1).padStart(2, '0') + '-01', to: asOf, kind: 'quarter', args: { q: Math.floor((M - 1) / 3) + 1, y: Y } };
      const out = A.V('SELECT SUM(vat) FROM sales WHERE day BETWEEN ? AND ?', [qq.from, qq.to]) || 0;
      const inP = A.V("SELECT SUM(vat) FROM purchase_orders WHERE status = 'received' AND received_on BETWEEN ? AND ?", [qq.from, qq.to]) || 0;
      const inE = A.V('SELECT SUM(vat) FROM expenses WHERE day BETWEEN ? AND ?', [qq.from, qq.to]) || 0;
      A.text = t('a_vat', { p: pt(qq), v: f.eur(out - inP - inE), o: f.eur(out), i: f.eur(inP + inE) });
      A.table = tbl([col(t('a_line')), col(t('a_amount'), 1)], [[t('a_vatOut'), f.eur(out)], [t('a_vatInPurch'), '−' + f.eur(inP)], [t('a_vatInExp'), '−' + f.eur(inE)], [t('a_vatResult'), f.eur(out - inP - inE)]]);
      A.note = t('a_vatNote');
      A.link = go('finance');
    } });

  /* ===================== META ===================== */
  add({ id: 'todo', re: [/\b(que (deberia|tengo que|debo) hacer|que hago|que atiendo|que me recomiendas|recomendaciones|recomendacion|consejos?|alertas?|avisos?|prioridades|urgente|what should i do|recommendations?|advice|alerts?|priorities|to do)\b/],
    examples: ['aq_todo'],
    run(q, A) {
      const list = IZ.insights.list().filter((a) => a.level === 'bad' || a.level === 'warn').slice(0, 5);
      A.text = list.length ? t('a_todo', { n: list.length }) : t('a_none_todo');
      A.table = tbl([col(t('a_priority')), col(t('a_what'))], list.map((a) => [t('lvl_' + a.level), a.title]));
      list.slice(0, 3).forEach((a) => (a.actions || []).slice(0, 1).forEach((x) => A.actions.push({ label: x.label, icon: 'arrow', run: x.go })));
      A.link = go('insights');
    } });

  add({ id: 'help', re: [/^(ayuda|help|hola|hi|hello|buenas|buenos dias|buenas tardes)$/, /\b(que (te )?puedo preguntar|que sabes|que puedes hacer|como funciona|what can (i|you) ask|what can you do|how does this work)\b/],
    examples: [],
    run(q, A) {
      A.text = t('a_help');
      A.suggest = ['aq_stock_product', 'aq_stock_low', 'aq_sales_month', 'aq_top', 'aq_topcust', 'aq_supplier', 'aq_campaigns', 'aq_profit'].map((k) => t(k));
    } });
})(window);
