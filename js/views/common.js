/* Hive Gestión · shared queries used by several sections. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const D = IZ.date;

  /* Memoize heavy computations until the data or the language changes. */
  IZ.rev = 0;
  IZ.on('data', () => { IZ.rev++; });
  const memo = {};
  IZ.memo = function (key, fn) {
    const k = IZ.rev + '|' + IZ.lang + '|' + key;
    if (!(k in memo)) { Object.keys(memo).forEach((x) => { if (!x.startsWith(IZ.rev + '|')) delete memo[x]; }); memo[k] = fn(); }
    return memo[k];
  };

  /* Sales totals for a date range, honouring the channel filter. */
  IZ.agg = function (from, to, extraSql, extraP) {
    const c = IZ.chan('s');
    return IZ.q1(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS total, COALESCE(SUM(net),0) AS net, COALESCE(SUM(cost),0) AS cost,
      COALESCE(SUM(items),0) AS items, COALESCE(SUM(discount),0) AS discount, COUNT(DISTINCT customer_id) AS customers
      FROM sales s WHERE day BETWEEN ? AND ? ${c.sql} ${extraSql || ''}`, [from, to].concat(c.p, extraP || []));
  };
  IZ.dlt = (cur, prev, p) => (p && p.hasPrev === false ? null : IZ.f.delta(cur, prev));

  /* Per-product sales over the last N days (default 90) up to the as-of date: qty, net, last sale day. */
  IZ.productVelocity = function (days) {
    days = days || 90;
    return IZ.memo('vel' + days, () => velocity(days));
  };
  function velocity(days) {
    const from = D.add(IZ.ctx.asOf, -(days - 1));
    const rows = IZ.q(`SELECT i.product_id AS id, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price / (1 + i.vat_rate)) AS net
      FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.day BETWEEN ? AND ? GROUP BY i.product_id`, [from, IZ.ctx.asOf]);
    const last = IZ.q(`SELECT i.product_id AS id, MAX(s.day) AS last FROM sale_items i JOIN sales s ON s.id = i.sale_id GROUP BY i.product_id`);
    const m = {};
    rows.forEach((r) => { m[r.id] = { qty: r.qty, net: r.net, daily: r.qty / days }; });
    last.forEach((r) => { (m[r.id] = m[r.id] || { qty: 0, net: 0, daily: 0 }).last = r.last; });
    return m;
  }

  /* Stock status rules (shared by Stock, Home and Recommendations). */
  IZ.RULES = {
    overstockDays: 120, // coverage above this = overstock
    deadDays: 90, // no sales in this many days = no movement
    lowMarginPct: 0.25, // gross margin below this = review price
    onTimeMin: 0.8, // supplier on-time rate below this = alert
    roasLow: 2, roasHigh: 5,
    salesDropPct: -0.05, salesGrowPct: 0.08,
    expenseSpikePct: 0.15,
    staffCostMax: 0.30
  };
  IZ.stockStatus = function (p, v) {
    if (!p.active) return 'inactive';
    if (p.stock <= 0) return 'out';
    if (p.stock <= p.min_stock) return 'low';
    const vel = v || { daily: 0 };
    if (!vel.last || D.diff(vel.last, IZ.ctx.asOf) >= IZ.RULES.deadDays) return 'dead';
    if (vel.daily > 0 && p.stock / vel.daily > IZ.RULES.overstockDays) return 'over';
    return 'ok';
  };
  IZ.stockPill = function (s) {
    if (s === 'dead') return IZ.pill('neutral', IZ.t('st_dead'), 'info');
    if (s === 'inactive') return IZ.pill('neutral', IZ.t('st_inactive'));
    return IZ.statusPill(s);
  };

  /* Product list with live stock, supplier, category and 90-day velocity. */
  IZ.productsFull = function () {
    return IZ.memo('products', productsFull).map((p) => Object.assign({}, p));
  };
  function productsFull() {
    const nm = IZ.nm();
    const vel = IZ.productVelocity(90);
    return IZ.q(`SELECT p.id, p.sku, p.${nm} AS name, p.name_es, p.name_en, p.category_id, c.${nm} AS category, c.code AS cat_code, p.supplier_id, su.name AS supplier,
      su.lead_time_days AS lead, p.stock, p.min_stock, p.reorder_qty, p.unit_cost, p.price, p.vat_rate, p.organic, p.local_basque, p.active, p.created_at
      FROM products p JOIN categories c ON c.id = p.category_id JOIN suppliers su ON su.id = p.supplier_id ORDER BY p.sku`).map((p) => {
      const v = vel[p.id] || { qty: 0, net: 0, daily: 0 };
      const netPrice = p.price / (1 + p.vat_rate);
      p.margin = netPrice > 0 ? (netPrice - p.unit_cost) / netPrice : 0;
      p.qty90 = v.qty; p.net90 = v.net; p.last = v.last || null;
      p.cover = v.daily > 0 ? p.stock / v.daily : null;
      p.value = p.stock * p.unit_cost;
      p.status = IZ.stockStatus(p, v);
      p.statusOrder = { out: 0, low: 1, dead: 2, over: 3, ok: 4, inactive: 5 }[p.status];
      return p;
    });
  }

  /* Supplier name without the legal form, for buttons */
  IZ.shortName = (s) => s.replace(/\s+(S\.\s?L\.|S\.\s?Coop\.|S\.\s?A\.)\.?$/i, '').trim();
  IZ.place = (city, prov) => (city === prov || !prov ? city : city + ' (' + prov + ')');
  IZ.nextId = (table) => (IZ.val(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ${table}`));
  IZ.nowStamp = () => { const d = new Date(); return IZ.ctx.asOf + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  IZ.chName = (c) => IZ.t('ch_' + c);
})(window);
