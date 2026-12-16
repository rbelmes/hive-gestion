/* Izadi · fictitious data generator.
   Builds the full SQLite database in the browser with a fixed seed: ~3 years of history,
   ~110,000 sales and ~300,000 sale lines. Same seed + same as-of date = same data. */
(function (root) {
  'use strict';
  const IZ = root.IZ = root.IZ || {};
  const D = IZ.date;

  IZ.SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE categories (id INTEGER PRIMARY KEY, code TEXT UNIQUE, name_es TEXT, name_en TEXT, vat_rate REAL, perishable INTEGER);
CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT, city TEXT, province TEXT, email TEXT, lead_time_days INTEGER,
  payment_terms_days INTEGER, organic_cert INTEGER, local_basque INTEGER, since TEXT);
CREATE TABLE products (id INTEGER PRIMARY KEY, sku TEXT UNIQUE, name_es TEXT, name_en TEXT, category_id INTEGER REFERENCES categories(id),
  supplier_id INTEGER REFERENCES suppliers(id), unit_cost REAL, price REAL, vat_rate REAL, stock INTEGER, min_stock INTEGER,
  reorder_qty INTEGER, organic INTEGER, local_basque INTEGER, active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE customers (id INTEGER PRIMARY KEY, first_name TEXT, last_name TEXT, email TEXT, city TEXT, postal_code TEXT,
  created_at TEXT, signup_channel TEXT, newsletter INTEGER, loyalty_card INTEGER);
CREATE TABLE employees (id INTEGER PRIMARY KEY, first_name TEXT, last_name TEXT, role TEXT, role_es TEXT, role_en TEXT, department TEXT,
  hire_date TEXT, end_date TEXT, contract TEXT, weekly_hours INTEGER, gross_salary_year REAL, sells_in_store INTEGER);
CREATE TABLE absences (id INTEGER PRIMARY KEY, employee_id INTEGER REFERENCES employees(id), start_date TEXT, end_date TEXT, type TEXT, days INTEGER);
CREATE TABLE campaigns (id INTEGER PRIMARY KEY, name_es TEXT, name_en TEXT, channel TEXT, target TEXT, start_date TEXT, end_date TEXT,
  budget REAL, spend REAL, impressions INTEGER, clicks INTEGER, promo_code TEXT, discount_pct REAL);
CREATE TABLE sales (id INTEGER PRIMARY KEY, day TEXT, hour INTEGER, channel TEXT, customer_id INTEGER REFERENCES customers(id),
  employee_id INTEGER REFERENCES employees(id), campaign_id INTEGER REFERENCES campaigns(id), payment TEXT, items INTEGER,
  total REAL, net REAL, vat REAL, cost REAL, discount REAL);
CREATE TABLE sale_items (id INTEGER PRIMARY KEY, sale_id INTEGER REFERENCES sales(id), product_id INTEGER REFERENCES products(id),
  qty INTEGER, unit_price REAL, unit_cost REAL, vat_rate REAL);
CREATE TABLE purchase_orders (id INTEGER PRIMARY KEY, supplier_id INTEGER REFERENCES suppliers(id), ordered_on TEXT, expected_on TEXT,
  received_on TEXT, status TEXT, net REAL, vat REAL, total REAL, note TEXT);
CREATE TABLE purchase_items (id INTEGER PRIMARY KEY, po_id INTEGER REFERENCES purchase_orders(id), product_id INTEGER REFERENCES products(id),
  qty INTEGER, unit_cost REAL, vat_rate REAL);
CREATE TABLE stock_movements (id INTEGER PRIMARY KEY, moved_at TEXT, product_id INTEGER REFERENCES products(id), type TEXT, qty INTEGER, reason TEXT);
CREATE TABLE expenses (id INTEGER PRIMARY KEY, day TEXT, category TEXT, description TEXT, net REAL, vat REAL, total REAL);
CREATE TABLE web_traffic (day TEXT, source TEXT, sessions INTEGER, PRIMARY KEY (day, source));

CREATE INDEX ix_sales_day ON sales(day);
CREATE INDEX ix_sales_channel_day ON sales(channel, day);
CREATE INDEX ix_sales_customer ON sales(customer_id);
CREATE INDEX ix_sales_campaign ON sales(campaign_id);
CREATE INDEX ix_items_sale ON sale_items(sale_id);
CREATE INDEX ix_items_product ON sale_items(product_id);
CREATE INDEX ix_po_supplier ON purchase_orders(supplier_id);
CREATE INDEX ix_pitems_po ON purchase_items(po_id);
CREATE INDEX ix_pitems_product ON purchase_items(product_id);
CREATE INDEX ix_mov_product ON stock_movements(product_id);
CREATE INDEX ix_exp_day ON expenses(day);

CREATE VIEW v_sale_lines AS
SELECT s.id AS sale_id, s.day, s.hour, s.channel, s.customer_id, s.employee_id, s.campaign_id,
       i.product_id, p.sku, p.name_es AS product_es, p.name_en AS product_en,
       c.code AS category, c.name_es AS category_es, c.name_en AS category_en, p.supplier_id,
       i.qty, i.unit_price, ROUND(i.qty * i.unit_price, 2) AS line_total,
       ROUND(i.qty * i.unit_price / (1 + i.vat_rate), 2) AS line_net, ROUND(i.qty * i.unit_cost, 2) AS line_cost,
       ROUND(i.qty * i.unit_price / (1 + i.vat_rate) - i.qty * i.unit_cost, 2) AS margin
FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id;

CREATE VIEW v_stock AS
SELECT p.id, p.sku, p.name_es, p.name_en, c.code AS category, p.supplier_id, p.stock, p.min_stock, p.reorder_qty,
       p.unit_cost, p.price, ROUND(p.stock * p.unit_cost, 2) AS stock_value,
       CASE WHEN p.stock <= 0 THEN 'out' WHEN p.stock <= p.min_stock THEN 'low' ELSE 'ok' END AS status, p.active
FROM products p JOIN categories c ON c.id = p.category_id;

CREATE VIEW v_monthly_sales AS
SELECT substr(day, 1, 7) AS month, channel, COUNT(*) AS orders, ROUND(SUM(total), 2) AS total,
       ROUND(SUM(net), 2) AS net, ROUND(SUM(cost), 2) AS cost, ROUND(SUM(net) - SUM(cost), 2) AS gross_margin
FROM sales GROUP BY 1, 2;
`;

  const CAT_PREFIX = { produce: 'FRU', bakery: 'PAN', cheese: 'QUE', oils: 'ACE', pantry: 'DES', preserves: 'CON', drinks: 'BEB', wine: 'VIN', tea: 'INF', superfoods: 'SUP', sweets: 'DUL', cosmetics: 'COS', supplements: 'HER' };
  const CAT_MARKUP = { produce: 1.45, bakery: 1.6, cheese: 1.55, oils: 1.5, pantry: 1.6, preserves: 1.65, drinks: 1.7, wine: 1.6, tea: 1.8, superfoods: 1.7, sweets: 1.75, cosmetics: 1.9, supplements: 1.85 };
  const PRICE_SCALE = 1.3; // Bilbao gourmet price level
  const FORMAT_POP = [1, 0.75, 0.42, 0.2];
  const MONTH_SEASON = [0.9, 0.88, 0.97, 1, 1, 0.97, 0.9, 0.72, 1, 1.03, 1.1, 1.45];
  const STORE_WEEKDAY = [0, 0.85, 0.9, 0.95, 1.0, 1.15, 1.45]; // Sunday closed
  const ONLINE_WEEKDAY = [1.1, 1.15, 1.05, 1, 1, 0.9, 0.8];
  const STORE_HOURS = [[10, 0.7], [11, 1], [12, 1.4], [13, 1.2], [17, 0.9], [18, 1.2], [19, 1.4], [20, 0.6]];
  const ONLINE_HOURS = [0.25, 0.12, 0.06, 0.04, 0.04, 0.08, 0.2, 0.45, 0.7, 0.85, 0.95, 1, 1.05, 1.1, 0.95, 0.9, 0.95, 1, 1.1, 1.25, 1.45, 1.6, 1.4, 0.8];
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const SS_EMPLOYER = 0.319; // approximate employer social security rate in Spain

  function easter(y) { // Anonymous Gregorian algorithm
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return D.iso(new Date(y, month - 1, day));
  }
  /* National + Basque Country public holidays (approximate list, enough for opening days). */
  IZ.holidays = function (y) {
    const e = easter(y);
    const list = ['01-01', '01-06', '05-01', '07-25', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'].map((md) => y + '-' + md);
    list.push(D.add(e, -3), D.add(e, -2), D.add(e, 1)); // Holy Thursday, Good Friday, Easter Monday
    return new Set(list);
  };

  function cumulative(weights) {
    const c = new Float64Array(weights.length);
    let s = 0;
    for (let i = 0; i < weights.length; i++) { s += weights[i]; c[i] = s; }
    return c;
  }
  function pickCum(cum, r) {
    const x = r() * cum[cum.length - 1];
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < x) lo = mid + 1; else hi = mid; }
    return lo;
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  const nicePrice = (p) => Math.max(0.49, Math.ceil(p * 10) / 10 - 0.01);
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/s\.( coop| l)\.?/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 18);

  /* Main entry. SQL = sql.js module. Returns a sql.js Database. */
  IZ.generateDatabase = async function (SQL, opts) {
    const asOf = opts.asOf, seed = opts.seed || 20261215, progress = opts.onProgress || (() => {});
    const r = IZ.rng(seed);
    const db = new SQL.Database();
    db.exec(IZ.SCHEMA);
    const START = (Number(asOf.slice(0, 4)) - 2) + '-01-01';
    const totalDays = D.diff(START, asOf) + 1;
    const yearsBefore = (day) => D.diff(day, asOf) / 365.25;
    const priceFactor = (day) => Math.pow(1.028, -yearsBefore(day)); // ~2.8 % yearly price increase
    const tick = () => new Promise((res) => setTimeout(res, 0));

    db.exec('BEGIN');
    /* ---------- categories ---------- */
    const cats = IZ.CATEGORIES.map((c, i) => ({ id: i + 1, code: c[0], es: c[1], en: c[2], vat: c[3], perishable: c[4], wStore: c[5], wOnline: c[6], season: c[7] }));
    const catByCode = {};
    let st = db.prepare('INSERT INTO categories VALUES (?,?,?,?,?,?)');
    cats.forEach((c) => { catByCode[c.code] = c; st.run([c.id, c.code, c.es, c.en, c.vat, c.perishable]); });
    st.free();

    /* ---------- suppliers ---------- */
    const basque = new Set(['Bizkaia', 'Gipuzkoa', 'Álava']);
    const sups = IZ.SUPPLIERS.map((s, i) => ({ id: i + 1, name: s[0], city: s[1], province: s[2], cats: s[3], lead: s[4], onTime: s[5], terms: s[6], org: s[7], local: basque.has(s[2]) ? 1 : 0 }));
    st = db.prepare('INSERT INTO suppliers VALUES (?,?,?,?,?,?,?,?,?,?)');
    sups.forEach((s) => {
      const since = D.add(START, -r.int(200, 2600));
      st.run([s.id, s.name, s.city, s.province, 'pedidos@' + slug(s.name) + '.example', s.lead, s.terms, s.org, s.local, since]);
    });
    st.free();

    /* ---------- products ---------- */
    const prods = [];
    const skuCount = {};
    IZ.BASE_PRODUCTS.forEach((b) => {
      const cat = catByCode[b[0]];
      const candidates = sups.filter((s) => s.cats.includes(b[0]));
      const primary = candidates.filter((s) => s.cats[0] === b[0]);
      const supplier = r.pick(primary.length && r() < 0.8 ? primary : candidates);
      const basePop = Math.exp(r.normal(0, 0.85));
      const formats = b[4].map((f) => [f[0], f[1], false]);
      if (!['produce', 'wine', 'cheese'].includes(b[0]) && r() < 0.42) formats.push([b[4][0][0], b[4][0][1] * 0.86, true]); // own label
      formats.forEach((fmtDef, fi) => {
        skuCount[cat.code] = (skuCount[cat.code] || 0) + 1;
        const cost = r2(b[3] * PRICE_SCALE * fmtDef[1] * (0.94 + r() * 0.12));
        let markup = CAT_MARKUP[cat.code] * (fmtDef[2] ? 1.12 : 1) * (0.97 + r() * 0.18);
        const lowMargin = r() < 0.04;
        if (lowMargin) markup = 1.12 + r() * 0.1;
        const price = nicePrice(cost * markup * (1 + cat.vat));
        const label = fmtDef[0];
        const labelEn = label.replace('bolsitas', 'tea bags').replace('caja', 'box').replace('granel', 'loose').replace('cáps.', 'caps').replace('uds.', 'pcs').replace('ud.', 'pc').replace('pieza', 'wheel').replace('lata', 'tin').replace('frasco', 'jar').replace('malla', 'net').replace('bolsa', 'bag').replace('individual', 'single').replace('entero', 'whole').replace(/(\d),(\d)/g, '$1.$2');
        const organic = /ecol/i.test(b[1]) ? 1 : (r() < 0.55 ? 1 : 0);
        const p = {
          id: prods.length + 1,
          sku: CAT_PREFIX[cat.code] + '-' + String(skuCount[cat.code]).padStart(4, '0'),
          es: b[1] + (fmtDef[2] ? ' Izadi' : '') + ' ' + label, en: b[2] + (fmtDef[2] ? ' Izadi' : '') + ' ' + labelEn, cat, supplier, cost, price, vat: cat.vat,
          pop: basePop * (fmtDef[2] ? 0.5 : (FORMAT_POP[fi] || 0.15)) * Math.exp(r.normal(0, 0.25)),
          organic, local: supplier.local,
          created: START, deadFrom: null
        };
        if (r() < 0.09) p.created = D.add(START, r.int(60, totalDays - 90)); // launched later
        if (r() < 0.035) p.deadFrom = D.add(asOf, -r.int(110, 220)); // demand stops: dead stock candidates
        prods.push(p);
      });
    });

    /* ---------- employees ---------- */
    const emps = IZ.EMPLOYEES.map((e, i) => ({ id: i + 1, first: e[0], last: e[1], role: e[2], es: e[3], en: e[4], dept: e[5], hire: e[6], end: e[7], contract: e[8], hours: e[9], salary: e[10], store: e[11] }));
    st = db.prepare('INSERT INTO employees VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    emps.forEach((e) => st.run([e.id, e.first, e.last, e.role, e.es, e.en, e.dept, e.hire, e.end, e.contract, e.hours, e.salary, e.store]));
    st.free();

    /* ---------- campaigns ---------- */
    const camps = [];
    const chByCode = {};
    IZ.CAMPAIGN_CHANNELS.forEach((c) => { chByCode[c[0]] = { code: c[0], cpm: c[1], ctr: c[2], eff: c[3] }; });
    const addCampaign = (es, en, channel, start, days, budget, discount, code) => {
      const ch = chByCode[channel];
      const end = D.add(start, days - 1);
      const eff = ch.eff * Math.exp(r.normal(0, 0.5));
      camps.push({ id: camps.length + 1, es, en, channel, target: (channel === 'local_event' || channel === 'flyers') ? 'store' : 'online', start, end, days, budget, eff, discount, code, ch });
    };
    for (let m = D.monthStart(START); m <= asOf; m = D.addMonths(m, 1)) {
      const mi = Number(m.slice(5, 7));
      const yy = m.slice(2, 4);
      const growth = 1 + 0.22 * (D.diff(START, m) / 365.25);
      addCampaign('Google Ads · búsqueda ' + MES[Number(m.slice(5,7))-1] + ' ' + m.slice(0,4), 'Google Ads · search ' + MON[Number(m.slice(5,7))-1] + ' ' + m.slice(0,4), 'google_ads', m, new Date(Number(m.slice(0, 4)), mi, 0).getDate(), Math.round((420 + r() * 220) * growth), 0, null);
      addCampaign('Newsletter mensual ' + MES[Number(m.slice(5,7))-1] + ' ' + m.slice(0,4), 'Monthly newsletter ' + MON[Number(m.slice(5,7))-1] + ' ' + m.slice(0,4), 'email', D.add(m, r.int(2, 8)), 5, 60 + r.int(0, 30), 0, null);
      IZ.CAMPAIGN_THEMES.filter((t) => t[2] === mi).forEach((t) => {
        const nCh = r() < 0.5 ? 2 : 1;
        const chans = ['instagram', 'meta_ads', 'influencer', 'local_event', 'flyers', 'instagram', 'meta_ads'];
        const used = new Set();
        for (let k = 0; k < nCh; k++) {
          let ch = r.pick(chans);
          if (used.has(ch)) continue;
          used.add(ch);
          const code = t[0].split(' ').pop().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().slice(0, 8) + yy;
          addCampaign(t[0] + ' ' + m.slice(0, 4), t[1] + ' ' + m.slice(0, 4), ch, D.add(m, r.int(0, 12)), r.int(7, 21), Math.round((300 + r() * 1900) * growth / 10) * 10, ch === 'local_event' ? 0 : (r() < 0.6 ? r.pick([0.1, 0.1, 0.15]) : 0), code);
        }
      });
    }
    const campActive = (day) => camps.filter((c) => c.start <= day && c.end >= day);

    /* ---------- daily simulation ---------- */
    const insSale = db.prepare('INSERT INTO sales VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const insItem = db.prepare('INSERT INTO sale_items VALUES (?,?,?,?,?,?,?)');
    const insCust = db.prepare('INSERT INTO customers VALUES (?,?,?,?,?,?,?,?,?,?)');
    const insPO = db.prepare('INSERT INTO purchase_orders VALUES (?,?,?,?,?,?,?,?,?,?)');
    const insPI = db.prepare('INSERT INTO purchase_items VALUES (?,?,?,?,?,?)');
    const insMov = db.prepare('INSERT INTO stock_movements VALUES (?,?,?,?,?,?)');
    const insWeb = db.prepare('INSERT INTO web_traffic VALUES (?,?,?)');

    let saleId = 0, itemId = 0, custId = 0, poId = 0, piId = 0, movId = 0;
    const customers = []; // {id, expires, w}
    let pool = [];
    const cityCum = cumulative(IZ.CITIES.map((c) => c[1]));
    const newCustomer = (day, channel) => {
      custId++;
      const first = r.pick(IZ.FIRST_NAMES), l1 = r.pick(IZ.LAST_NAMES), l2 = r.pick(IZ.LAST_NAMES);
      const city = channel === 'store' ? (r() < 0.72 ? IZ.CITIES[0] : IZ.CITIES[1 + r.int(0, 6)]) : IZ.CITIES[pickCum(cityCum, r)];
      const email = (first + '.' + l1 + custId).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9.]/g, '') + '@example.com';
      insCust.run([custId, first, l1 + ' ' + l2, email, city[0], city[2] + String(r.int(1, 99)).padStart(2, '0'), day, channel,
        r() < (channel === 'online' ? 0.55 : 0.3) ? 1 : 0, channel === 'store' ? 1 : (r() < 0.2 ? 1 : 0)]);
      const long = r() < 0.3;
      const c = { id: custId, expires: long ? '9999' : D.add(day, Math.round(-Math.log(1 - r()) * 420) + 20), w: 1 + Math.floor(Math.pow(r(), 3) * 5) };
      customers.push(c);
      for (let k = 0; k < c.w; k++) pool.push(c);
      return c.id;
    };
    const pickCustomer = (day) => {
      for (let k = 0; k < 6; k++) { const c = pool[Math.floor(r() * pool.length)]; if (c && c.expires >= day) return c.id; }
      return null;
    };

    const accum = new Float64Array(prods.length + 1); // qty sold since the last purchase order, per product
    const sold60 = new Float64Array(prods.length + 1);
    const lastSold = new Array(prods.length + 1).fill(null);
    const monthQty = new Float64Array(prods.length + 1);
    const supProds = {};
    prods.forEach((p) => { (supProds[p.supplier.id] = supProds[p.supplier.id] || []).push(p); });
    const nextOrder = {};
    const cycle = {};
    sups.forEach((s) => { cycle[s.id] = s.cats[0] === 'produce' || s.cats[0] === 'bakery' ? r.int(3, 4) : r.int(9, 21); nextOrder[s.id] = D.add(START, r.int(0, cycle[s.id])); });

    let cumStore = null, cumOnline = null, curMonth = '';
    const holidaysByYear = {};
    let paymentCard = 0;
    const monthAgg = {}; // ym -> {online, cardSales}
    const storeStaffFor = (day, wd) => {
      const l = emps.filter((e) => e.store && e.hire <= day && (!e.end || e.end >= day) && (e.role !== 'sales_assoc' || e.hours >= 30 || wd === 5 || wd === 6));
      l.cum = cumulative(l.map((e) => (e.role === 'nutrition' ? 0.6 : e.role === 'store_manager' ? 0.8 : 1) * e.hours));
      return l;
    };

    function makeSale(day, channel, campaign, staff) {
      saleId++;
      const isStore = channel === 'store';
      const hourW = isStore ? STORE_HOURS : null;
      let hour;
      if (isStore) { const c = cumulative(hourW.map((h) => h[1])); hour = hourW[pickCum(c, r)][0]; } else { hour = pickCum(onlineHourCum, r); }
      let customer = null;
      if (isStore) { if (r() < 0.42) customer = (pool.length && r() > 0.07) ? pickCustomer(day) : newCustomer(day, 'store'); }
      else customer = (pool.length < 50 || r() < 0.2) ? newCustomer(day, 'online') : pickCustomer(day);
      if (!isStore && customer == null) customer = newCustomer(day, 'online');
      const nLines = isStore ? 1 + r.poisson(1.35) : 2 + r.poisson(2.5);
      const cum = isStore ? cumStore : cumOnline;
      const lines = new Map();
      for (let k = 0; k < nLines; k++) {
        const idx = pickCum(cum, r);
        const p = prods[idx];
        const q = p.cat.code === 'produce' ? 1 + r.poisson(0.6) : (r() < (isStore ? 0.15 : 0.25) ? 2 : 1);
        lines.set(p, (lines.get(p) || 0) + q);
      }
      const pf = priceFactor(day);
      const disc = campaign && campaign.discount ? campaign.discount : 0;
      let total = 0, net = 0, cost = 0, discount = 0, items = 0;
      const rows = [];
      lines.forEach((q, p) => {
        const list = r2(p.price * pf);
        const unit = r2(list * (1 - disc));
        const uc = r2(p.cost * pf);
        const lt = r2(unit * q), ln = r2(lt / (1 + p.vat)), lc = r2(uc * q);
        total += lt; net += ln; cost += lc; discount += r2((list - unit) * q); items += q;
        itemId++;
        rows.push([itemId, saleId, p.id, q, unit, uc, p.vat]);
        accum[p.id] += q; monthQty[p.id] += q; lastSold[p.id] = day;
        if (D.diff(day, asOf) < 60) sold60[p.id] += q;
      });
      const pay = isStore ? (r() < 0.62 + 0.04 * (1 - yearsBefore(day) / 3) ? 'card' : (r() < 0.75 ? 'cash' : 'bizum')) : (r() < 0.74 ? 'card' : (r() < 0.55 ? 'bizum' : 'paypal'));
      const emp = isStore && staff.length ? staff[pickCum(staff.cum, r)].id : null;
      insSale.run([saleId, day, hour, channel, customer, emp, campaign ? campaign.id : null, pay, items, r2(total), r2(net), r2(total - net), r2(cost), r2(discount)]);
      rows.forEach((row) => insItem.run(row));
      const ym = day.slice(0, 7);
      const ma = monthAgg[ym] = monthAgg[ym] || { online: 0, card: 0 };
      if (!isStore) ma.online++;
      if (pay === 'card') { ma.card += total; paymentCard += total; }
      return total;
    }
    const onlineHourCum = cumulative(ONLINE_HOURS);

    function rebuildWeights(day) {
      const mi = Number(day.slice(5, 7)) - 1;
      const ws = new Float64Array(prods.length), wo = new Float64Array(prods.length);
      prods.forEach((p, i) => {
        const alive = p.created <= day && (!p.deadFrom || p.deadFrom > day) ? 1 : 0;
        const base = p.pop * p.cat.season[mi] * alive;
        ws[i] = base * p.cat.wStore;
        wo[i] = base * p.cat.wOnline;
      });
      cumStore = cumulative(ws); cumOnline = cumulative(wo);
    }

    function monthEnd(ym) {
      /* waste on perishables and occasional stock count corrections */
      prods.forEach((p) => {
        const q = monthQty[p.id];
        if (p.cat.perishable && q > 3 && r() < 0.8) {
          const w = Math.max(1, Math.round(q * (0.015 + r() * 0.04)));
          movId++; insMov.run([movId, ym + '-' + String(r.int(20, 28)).padStart(2, '0') + ' 21:00', p.id, 'waste', -w, r.pick(['caducidad', 'producto dañado', 'merma de frescos'])]);
        } else if (q > 0 && r() < 0.012) {
          const w = r.pick([-2, -1, -1, 1, 2]);
          movId++; insMov.run([movId, ym + '-' + String(r.int(1, 28)).padStart(2, '0') + ' 09:00', p.id, 'count', w, 'recuento de inventario']);
        }
        monthQty[p.id] = 0;
      });
    }

    function purchaseOrders(day) {
      sups.forEach((s) => {
        if (day < nextOrder[s.id]) return;
        nextOrder[s.id] = D.add(day, cycle[s.id] + r.int(-1, 1));
        const list = (supProds[s.id] || []).filter((p) => accum[p.id] > 0);
        if (!list.length) return;
        poId++;
        const pf = priceFactor(day);
        let netT = 0, vatT = 0;
        list.forEach((p) => {
          let q = Math.max(1, Math.round(accum[p.id] * (0.94 + r() * 0.1)));
          if (!p.cat.perishable && q >= 12) q = Math.round(q / 6) * 6;
          accum[p.id] = 0;
          const uc = r2(p.cost * pf);
          piId++; insPI.run([piId, poId, p.id, q, uc, p.vat]);
          netT += uc * q; vatT += uc * q * p.vat;
        });
        const expected = D.add(day, s.lead);
        const late = r() > s.onTime;
        let received = late ? D.add(expected, r.int(1, Math.max(2, s.lead + 2))) : D.add(expected, r() < 0.2 ? -1 : 0);
        if (received < D.add(day, 1)) received = D.add(day, 1);
        let status = 'received';
        if (received > asOf) { status = 'pending'; received = null; }
        else if (r() < 0.004) { status = 'cancelled'; received = null; }
        insPO.run([poId, s.id, day, expected, received, status, r2(netT), r2(vatT), r2(netT + vatT), null]);
      });
    }

    for (let i = 0; i < totalDays; i++) {
      const day = D.add(START, i);
      const ym = day.slice(0, 7);
      if (ym !== curMonth) {
        if (curMonth) monthEnd(curMonth);
        curMonth = ym;
        rebuildWeights(day);
        pool = pool.filter((c) => c.expires >= day);
        progress(i / totalDays, 'sales');
        await tick();
      }
      const y = Number(day.slice(0, 4));
      const hol = holidaysByYear[y] = holidaysByYear[y] || IZ.holidays(y);
      const wd = D.weekday(day);
      const mi = Number(day.slice(5, 7)) - 1;
      const yrs = D.diff(START, day) / 365.25;
      const xmas = (mi === 11 && Number(day.slice(8)) >= 10 && Number(day.slice(8)) <= 24) ? 1.35 : 1;
      const active = campActive(day);
      const staff = storeStaffFor(day, wd);
      /* store */
      if (wd !== 0 && !hol.has(day)) {
        const lambda = 112 * (1 + 0.045 * yrs) * MONTH_SEASON[mi] * STORE_WEEKDAY[wd] * xmas * (0.92 + r() * 0.16);
        const n = r.poisson(lambda);
        for (let k = 0; k < n; k++) makeSale(day, 'store', null, staff);
        active.filter((c) => c.target === 'store').forEach((c) => {
          const extra = r.poisson((c.budget * c.eff) / c.days / 31);
          for (let k = 0; k < extra; k++) makeSale(day, 'store', c, staff);
        });
      }
      /* online */
      const lambdaO = 24 * Math.pow(1.3, yrs) * MONTH_SEASON[mi] * ONLINE_WEEKDAY[wd] * (xmas > 1 ? 1.25 : 1) * (hol.has(day) ? 0.85 : 1) * (0.9 + r() * 0.2);
      const nO = r.poisson(lambdaO);
      for (let k = 0; k < nO; k++) makeSale(day, 'online', null, staff);
      let extraOnline = 0, paidToday = 0;
      active.filter((c) => c.target === 'online').forEach((c) => {
        const extra = r.poisson((c.budget * c.eff) / c.days / 62);
        extraOnline += extra;
        if (c.channel !== 'email') paidToday += c.budget / c.days;
        for (let k = 0; k < extra; k++) makeSale(day, 'online', c, staff);
      });
      /* web sessions */
      const orders = nO + extraOnline;
      const sessions = orders / (0.019 + r() * 0.006);
      const paidShare = Math.min(0.42, 0.08 + paidToday / 900);
      const emailShare = active.some((c) => c.channel === 'email') ? 0.12 : 0.04;
      const socialShare = active.some((c) => c.channel === 'instagram' || c.channel === 'influencer' || c.channel === 'meta_ads') ? 0.2 : 0.12;
      const rest = Math.max(0.1, 1 - paidShare - emailShare - socialShare);
      insWeb.run([day, 'organic', Math.round(sessions * rest * 0.62)]);
      insWeb.run([day, 'direct', Math.round(sessions * rest * 0.38)]);
      insWeb.run([day, 'paid', Math.round(sessions * paidShare)]);
      insWeb.run([day, 'social', Math.round(sessions * socialShare)]);
      insWeb.run([day, 'email', Math.round(sessions * emailShare)]);
      purchaseOrders(day);
    }
    monthEnd(curMonth);
    progress(0.92, 'stock');
    await tick();

    /* ---------- campaigns: insert with real spend, impressions and clicks ---------- */
    st = db.prepare('INSERT INTO campaigns VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    camps.forEach((c) => {
      const elapsed = Math.min(1, (D.diff(c.start, asOf) + 1) / c.days);
      if (elapsed <= 0) return;
      const spend = r2(c.budget * elapsed * (0.86 + r() * 0.16));
      const impressions = Math.round(spend / c.ch.cpm * 1000 * (0.8 + r() * 0.4));
      const clicks = Math.round(impressions * c.ch.ctr * (0.7 + r() * 0.6));
      st.run([c.id, c.es, c.en, c.channel, c.target, c.start, c.end, c.budget, spend, impressions, clicks, c.code, c.discount]);
      c.spend = spend;
    });
    st.free();

    /* ---------- final stock levels ---------- */
    st = db.prepare('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    prods.forEach((p) => {
      const daily = sold60[p.id] / 60;
      const lead = p.supplier.lead + cycle[p.supplier.id];
      const min = Math.max(2, Math.ceil(daily * (p.supplier.lead + 4) * 1.3));
      const reorder = Math.max(6, Math.ceil(daily * 30));
      let stock;
      const u = r();
      if (p.deadFrom) stock = r.int(8, 40);
      else if (u < 0.03) stock = 0;
      else if (u < 0.12) stock = Math.max(0, Math.floor(min * (0.3 + r() * 0.6)));
      else if (u < 0.155) stock = Math.ceil(Math.max(daily, 0.1) * r.int(125, 200));
      else stock = Math.max(min + 1, Math.ceil(daily * r.int(p.supplier.lead + 10, lead + 35)));
      st.run([p.id, p.sku, p.es, p.en, p.cat.id, p.supplier.id, p.cost, p.price, p.vat, stock, min, reorder, p.organic, p.local, 1, p.created]);
    });
    st.free();

    /* ---------- absences ---------- */
    st = db.prepare('INSERT INTO absences VALUES (?,?,?,?,?,?)');
    let absId = 0;
    const lastYear = Number(asOf.slice(0, 4));
    emps.forEach((e) => {
      for (let y = Number(START.slice(0, 4)); y <= lastYear; y++) {
        const blocks = e.store ? [r.int(5, 9), r.int(5, 8), 22] : [r.int(9, 12), r.int(4, 6), 22];
        let left = 22;
        blocks.forEach((len, bi) => {
          const days = bi === 2 ? left : Math.min(left, len);
          if (days <= 0) return;
          left -= days;
          const startMonth = bi === 0 ? (e.store ? r.pick([1, 2, 5, 9, 10]) : r.pick([6, 7])) : (bi === 1 ? r.pick([3, 4, 10]) : r.pick([5, 9, 11]));
          const s = y + '-' + String(startMonth + 1).padStart(2, '0') + '-' + String(r.int(1, 15)).padStart(2, '0');
          const end = D.add(s, Math.round(days * 1.4) - 1);
          if (s < e.hire || (e.end && s > e.end) || s > D.add(asOf, 60)) return;
          absId++; st.run([absId, e.id, s, end, 'vacation', days]);
        });
        if (r() < 0.45) {
          const s = y + '-' + String(r.int(1, 12)).padStart(2, '0') + '-' + String(r.int(1, 25)).padStart(2, '0');
          const days = r.int(2, 12);
          if (s >= e.hire && (!e.end || s <= e.end) && s <= asOf) { absId++; st.run([absId, e.id, s, D.add(s, days - 1), 'sick_leave', days]); }
        }
        for (let k = 0; k < 2; k++) {
          const s = y + '-' + String(r.int(1, 12)).padStart(2, '0') + '-' + String(r.int(1, 28)).padStart(2, '0');
          if (s >= e.hire && (!e.end || s <= e.end) && s <= D.add(asOf, 30)) { absId++; st.run([absId, e.id, s, s, k === 0 ? 'personal' : 'training', 1]); }
        }
      }
    });
    st.free();

    /* ---------- expenses ---------- */
    st = db.prepare('INSERT INTO expenses VALUES (?,?,?,?,?,?,?)');
    let expId = 0;
    const exp = (day, cat, desc, net, vatRate) => { if (day > asOf || net <= 0) return; expId++; st.run([expId, day, cat, desc, r2(net), r2(net * vatRate), r2(net * (1 + vatRate))]); };
    for (let m = D.monthStart(START); m <= asOf; m = D.addMonths(m, 1)) {
      const ym = m.slice(0, 7);
      const mi = Number(ym.slice(5)) - 1;
      const last = D.iso(new Date(Number(ym.slice(0, 4)), mi + 1, 0));
      const yrs = D.diff(START, m) / 365.25;
      const infl = Math.pow(1.03, yrs);
      exp(m, 'rent', 'Alquiler local Bilbao', 4200 * (yrs >= 2 ? 1.032 * 1.028 : yrs >= 1 ? 1.032 : 1), 0.21);
      exp(D.add(m, 2), 'rent', 'Alquiler almacén Basauri', 1250 * infl, 0.21);
      exp(D.add(m, 9), 'utilities', 'Electricidad, agua y gas', (780 + (mi <= 1 || mi >= 10 ? 420 : mi >= 5 && mi <= 7 ? 260 : 120)) * infl * (0.9 + r() * 0.2), 0.21);
      exp(D.add(m, 4), 'software', 'TPV, tienda online y suscripciones', 465 * infl, 0.21);
      exp(D.add(m, 4), 'insurance', 'Seguro multirriesgo y RC', 248 * infl, 0);
      exp(D.add(m, 6), 'advisory', 'Asesoría laboral y fiscal', 360 * infl, 0.21);
      if (r() < 0.35) exp(D.add(m, r.int(5, 25)), 'maintenance', r.pick(['Reparación cámara frigorífica', 'Mantenimiento climatización', 'Pintura y pequeñas reformas', 'Revisión TPV y básculas']), 180 + r() * 900, 0.21);
      if (last <= asOf) {
        let payroll = 0;
        emps.forEach((e) => {
          const mStart = m, mEnd = last;
          if (e.hire > mEnd || (e.end && e.end < mStart)) return;
          payroll += e.salary * Math.pow(1.025, -yearsBefore(last)) / 12;
        });
        exp(last, 'payroll', 'Nóminas', payroll, 0);
        exp(last, 'social_security', 'Seguridad Social a cargo de la empresa', payroll * SS_EMPLOYER, 0);
        const ma = monthAgg[ym] || { online: 0, card: 0 };
        exp(last, 'shipping', 'Envíos de pedidos online', ma.online * 3.9 * infl, 0.21);
        exp(last, 'packaging', 'Embalajes y bolsas compostables', (ma.online * 0.65 + 180) * infl, 0.21);
        exp(last, 'payment_fees', 'Comisiones TPV y pasarela de pago', ma.card * 0.0045, 0);
      }
    }
    camps.forEach((c) => { if (c.spend) exp(c.start, 'marketing', 'Campaña: ' + c.es, c.spend, c.channel === 'email' ? 0.21 : 0.21); });
    st.free();

    /* ---------- meta ---------- */
    st = db.prepare('INSERT INTO meta VALUES (?,?)');
    [['as_of', asOf], ['start', START], ['seed', String(seed)], ['generated_at', new Date().toISOString()], ['app_version', IZ.BRAND.version], ['store', 'Izadi · Bilbao']].forEach((m) => st.run(m));
    st.free();
    [insSale, insItem, insCust, insPO, insPI, insMov, insWeb].forEach((s) => s.free());
    db.exec('COMMIT');
    progress(1, 'done');
    return db;
  };
})(typeof window !== 'undefined' ? window : globalThis);
