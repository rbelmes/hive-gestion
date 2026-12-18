/* Hive Gestión · "Pregúntale a tu tienda": rule-based engine (no AI, no network).
 *
 * Contract shared with any future engine (e.g. a real LLM behind a server):
 *   IZ.assistant.ask(text, ctx) -> Promise<Answer>
 *   Answer = { ok, text, table?, chart?, sql: [{sql, params}], link?, actions?: [{label, icon, run}], suggest?: [string], ctx }
 *   ctx    = opaque follow-up state returned by the previous answer (the UI just passes it back).
 * To plug another engine: IZ.assistant.setEngine({ name, ask(text, ctx) }). The chat view does not change.
 *
 * Parsing pipeline: normalize → period → channel → entities (supplier, employee, customer, category, product) → intent score → run.
 */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const D = IZ.date, t = IZ.t;

  /* ---------- Text helpers ---------- */
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n')
    .replace(/[^a-z0-9%\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const stem = (w) => (w.length > 4 && /es$/.test(w) && !/[aeiou]es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) ? w.slice(0, -1) : w);
  const STOP = new Set(('a al algo alguno algun ante como con cual cuales cuanto cuanta cuantos cuantas de del desde donde el en entre era es esta este esto estos estas ha han hay hasta la las le les lo los me mi mis muy nos o para pero por que quien quienes se ser si sin sobre su sus te tengo tenemos tiene tienen tu tus un una uno unos unas y ya yo dime decime dame muestrame mostrame ensename quiero saber podes puedes podrias favor porfa hola gracias ver mira cual cuales queda quedan ' +
    'the a an and are at be by can could do does for from give have how i in is it me much many my of on or our please show tell that this to was what when where which who with would you your left there any some').split(' '));
  const words = (s) => s.split(' ').filter(Boolean);

  /* ---------- Vocabulary built once per data revision ---------- */
  const CAT_SYN = {
    produce: 'fruta frutas verdura verduras hortaliza hortalizas fruteria huerta produce fruit veg vegetables',
    bakery: 'pan panes panaderia cereal cereales harina harinas pasta bakery bread cereals flour',
    cheese: 'queso quesos lacteo lacteos leche yogur yogures huevo huevos cheese dairy milk eggs yogurt',
    oils: 'aceite aceites vinagre vinagres aove oil oils vinegar vinegars',
    pantry: 'despensa legumbre legumbres arroz pantry pulses rice',
    preserves: 'conserva conservas mermelada mermeladas preserves jam canned',
    drinks: 'zumo zumos kombucha bebida bebidas juice juices drinks',
    wine: 'vino vinos txakoli sidra cerveza cervezas wine wines cider beer alcohol',
    tea: 'te infusion infusiones cafe tea teas coffee herbal',
    superfoods: 'superalimento superalimentos semilla semillas fruto frutos seco secos superfood superfoods seeds nuts',
    sweets: 'dulce dulces chocolate chocolates bombon bombones galleta galletas sweets chocolate biscuits',
    cosmetics: 'cosmetica cosmeticos jabon jabones crema cremas cosmetic cosmetics soap',
    supplements: 'suplemento suplementos herbolario vitamina vitaminas proteina supplement supplements herbalist vitamins protein'
  };
  /* Intent keyword words must not be read as product names */
  const INTENT_WORDS = new Set(('stock existencias inventario quedan queda reponer pedir comprar compre compras compra vendi vendimos venta ventas vender vende vendo facture facturacion factura ingreso ingresos producto productos articulo articulos ' +
    'margen margenes beneficio ganancia ganancias ebitda resultado gasto gastos gaste iva impuesto cliente clientes proveedor proveedores pedido pedidos campana campanas marketing roas empleado empleados dependiente dependientes vacaciones ausencia ausencias ' +
    'personal plantilla nomina nominas coste costes costo ticket medio dia dias hora horas semana mes meses ano anos hoy ayer mas menos mejor mejores peor peores top valor agotado agotados sin movimiento sobrestock categoria categorias total ' +
    'sold sales sell selling revenue product products item items margin profit expenses spend spent vat tax customer customers supplier suppliers order orders campaign campaigns employee employees staff holiday holidays cost costs average best worst most least value out category categories week month year today yesterday day days hour hours ' +
    'online web internet tienda fisica presencial store shop physical venden vendio vendieron vendemo compran compro compraron gasta gastan paga pagan cuesta cuestan new nuevo nuevos nueva nuevas mejor peor least most top 10 5 20 cuanto cuantos cuanta cuantas much many quien who trafico visitas traffic visits pago pagos payment payments metodo metodos hacer deberia should recomendaciones recomienda ayuda help pregunta preguntas puedo').split(' '));

  let VOC = null, vocRev = -1;
  function vocab() {
    if (VOC && vocRev === IZ.rev + IZ.lang) return VOC;
    const products = IZ.q('SELECT p.id, p.sku, p.name_es, p.name_en, p.supplier_id, p.category_id FROM products p WHERE p.active = 1')
      .map((p) => ({ id: p.id, sku: p.sku.toLowerCase(), supplier_id: p.supplier_id, category_id: p.category_id, toks: new Set(words(norm(p.name_es + ' ' + p.name_en)).map(stem)),
        seqs: [words(norm(p.name_es)).map(stem), words(norm(p.name_en)).map(stem)] }));
    const pvoc = new Set(); products.forEach((p) => p.toks.forEach((w) => pvoc.add(w)));
    const cats = IZ.q('SELECT id, code, name_es, name_en FROM categories').map((c) => ({ id: c.id, code: c.code, toks: new Set(words(norm((CAT_SYN[c.code] || '') + ' ' + c.name_es + ' ' + c.name_en)).filter((w) => !STOP.has(w) && w.length > 2).map(stem)) }));
    const generic = new Set(['sl', 'coop', 'sa', 'del', 'de', 'la', 'el', 'y', 'en'].concat([...pvoc]).concat(...cats.map((c) => [...c.toks])));
    const suppliers = IZ.q('SELECT id, name FROM suppliers').map((s) => ({ id: s.id, name: s.name, toks: words(norm(s.name)).map(stem).filter((w) => w.length > 3 && !generic.has(w)) }));
    const employees = IZ.q('SELECT id, first_name, last_name, end_date FROM employees').map((e) => ({ id: e.id, first: norm(e.first_name), last: words(norm(e.last_name)) }));
    VOC = { products, pvoc, cats, suppliers, employees };
    vocRev = IZ.rev + IZ.lang;
    return VOC;
  }

  /* ---------- Period ---------- */
  const MONTHS = { enero: 1, january: 1, jan: 1, febrero: 2, february: 2, feb: 2, marzo: 3, march: 3, mar: 3, abril: 4, april: 4, apr: 4, mayo: 5, may: 5, junio: 6, june: 6, jun: 6,
    julio: 7, july: 7, jul: 7, agosto: 8, august: 8, aug: 8, septiembre: 9, setiembre: 9, september: 9, sept: 9, sep: 9, octubre: 10, october: 10, oct: 10, noviembre: 11, november: 11, nov: 11, diciembre: 12, december: 12, dec: 12, dic: 12 };
  const NUMW = { un: 1, una: 1, uno: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6, siete: 7, seven: 7, ocho: 8, eight: 8, nueve: 9, nine: 9, diez: 10, ten: 10, doce: 12, twelve: 12 };
  const lastDay = (y, m) => new Date(y, m, 0).getDate();
  const ym = (y, m) => y + '-' + String(m).padStart(2, '0');

  /* Returns { from, to, kind, args, txt } with the matched text removed from txt, or null. */
  function parsePeriod(txt) {
    const asOf = IZ.ctx.asOf, Y = Number(asOf.slice(0, 4)), M = Number(asOf.slice(5, 7));
    const take = (re) => { const m = txt.match(re); if (m) txt = (txt.slice(0, m.index) + ' ' + txt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(); return m; };
    let m, p = null;
    if ((m = take(/\b(?:(?:en )?los |the )?(?:ultim[oa]s?|pasad[oa]s|last|past) (\d+|[a-z]+) (dias?|days?|semanas?|weeks?|mes(?:es)?|months?|anos?|years?)\b/))) {
      const n = Number(m[1]) || NUMW[m[1]] || 0, u = m[2];
      if (n > 0) {
        if (/^(dia|day)/.test(u)) p = { from: D.add(asOf, -(n - 1)), to: asOf, kind: 'lastN', args: { n, u: 'd' } };
        else if (/^(semana|week)/.test(u)) p = { from: D.add(asOf, -(7 * n - 1)), to: asOf, kind: 'lastN', args: { n, u: 'w' } };
        else if (/^(mes|month)/.test(u)) p = { from: D.add(D.addMonths(asOf, -n), 1), to: asOf, kind: 'lastN', args: { n, u: 'm' } };
        else p = { from: D.add(D.addMonths(asOf, -12 * n), 1), to: asOf, kind: 'lastN', args: { n, u: 'y' } };
      }
    } else if ((m = take(/\b(?:hoy|today)\b/))) p = { from: asOf, to: asOf, kind: 'today' };
    else if ((m = take(/\b(?:ayer|yesterday)\b/))) { const d = D.add(asOf, -1); p = { from: d, to: d, kind: 'yesterday' }; }
    else if ((m = take(/\b(?:esta semana|this week)\b/))) p = { from: D.add(asOf, -((D.weekday(asOf) + 6) % 7)), to: asOf, kind: 'thisWeek' };
    else if ((m = take(/\b(?:(?:la )?semana pasada|(?:la )?ultima semana|last week|previous week)\b/))) { const mon = D.add(asOf, -((D.weekday(asOf) + 6) % 7) - 7); p = { from: mon, to: D.add(mon, 6), kind: 'lastWeek' }; }
    else if ((m = take(/\b(?:este mes|this month|en lo que va (?:de|del) mes|mes actual)\b/))) p = { from: D.monthStart(asOf), to: asOf, kind: 'thisMonth' };
    else if ((m = take(/\b(?:(?:el )?mes pasado|(?:el )?mes anterior|(?:el )?ultimo mes|last month|previous month)\b/))) { const s = D.addMonths(D.monthStart(asOf), -1); p = { from: s, to: s.slice(0, 8) + lastDay(Number(s.slice(0, 4)), Number(s.slice(5, 7))), kind: 'month', args: { ym: s.slice(0, 7) } }; }
    else if ((m = take(/\b(?:este trimestre|this quarter)\b/))) { const q = Math.floor((M - 1) / 3); p = { from: ym(Y, q * 3 + 1) + '-01', to: asOf, kind: 'quarter', args: { q: q + 1, y: Y } }; }
    else if ((m = take(/\b(?:(?:el )?trimestre pasado|(?:el )?trimestre anterior|last quarter|previous quarter)\b/))) { let q = Math.floor((M - 1) / 3) - 1, y = Y; if (q < 0) { q = 3; y--; } p = { from: ym(y, q * 3 + 1) + '-01', to: ym(y, q * 3 + 3) + '-' + lastDay(y, q * 3 + 3), kind: 'quarter', args: { q: q + 1, y } }; }
    else if ((m = take(/\b(?:este ano|this year|en lo que va (?:de|del) ano|ytd)\b/))) p = { from: Y + '-01-01', to: asOf, kind: 'year', args: { y: Y } };
    else if ((m = take(/\b(?:(?:el )?ano pasado|(?:el )?ano anterior|last year|previous year)\b/))) p = { from: (Y - 1) + '-01-01', to: (Y - 1) + '-12-31', kind: 'year', args: { y: Y - 1 } };
    else if ((m = take(/\b(?:(?:en |por |durante )?(?:la )?(?:campana de )?navidad(?:es)?|(?:at |over )?christmas)(?: (?:de |del )?(20\d\d))?\b/))) {
      let y = m[1] ? Number(m[1]) : (asOf >= Y + '-12-01' ? Y : Y - 1);
      p = { from: y + '-12-01', to: (y + 1) + '-01-06', kind: 'xmas', args: { y } };
    } else if ((m = take(/\b(?:desde siempre|todo el historico|historico|desde el principio|all time|ever|since the start)\b/))) p = { from: IZ.ctx.start, to: asOf, kind: 'all' };
    else if ((m = take(/\b(?:(?:en|de|in|for) )?(?:el mes de )?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december|sept|dic)(?: (?:de |del |of )?(20\d\d))?\b/))) {
      const mo = MONTHS[m[1]]; let y = m[2] ? Number(m[2]) : (mo > M ? Y - 1 : Y);
      p = { from: ym(y, mo) + '-01', to: ym(y, mo) + '-' + lastDay(y, mo), kind: 'month', args: { ym: ym(y, mo) } };
    } else if ((m = take(/\b(?:(?:en|del|de|in|for|during) (?:el )?(?:ano )?)?(20\d\d)\b/))) { const y = Number(m[1]); p = { from: y + '-01-01', to: y + '-12-31', kind: 'year', args: { y } }; }
    if (p) {
      if (p.to > asOf) p.to = asOf;
      if (p.from < IZ.ctx.start) { p.from = IZ.ctx.start; p.clipped = true; }
      p.empty = p.from > p.to;
    }
    return { p, txt };
  }
  function defaultPeriod(code) {
    const asOf = IZ.ctx.asOf;
    if (code === '30d') return { from: D.add(asOf, -29), to: asOf, kind: 'lastN', args: { n: 30, u: 'd' }, dflt: true };
    if (code === '90d') return { from: D.add(asOf, -89), to: asOf, kind: 'lastN', args: { n: 90, u: 'd' }, dflt: true };
    if (code === '12m') return { from: D.add(asOf, -364), to: asOf, kind: 'lastN', args: { n: 12, u: 'm' }, dflt: true };
    if (code === 'ytd') return { from: D.yearStart(asOf), to: asOf, kind: 'year', args: { y: Number(asOf.slice(0, 4)) }, dflt: true };
    return { from: IZ.ctx.start, to: asOf, kind: 'all', dflt: true };
  }
  /* "en noviembre de 2026", "en los últimos 30 días"… */
  function periodText(p) {
    const a = p.args || {};
    switch (p.kind) {
      case 'today': return t('ap_today');
      case 'yesterday': return t('ap_yesterday');
      case 'thisWeek': return t('ap_thisWeek');
      case 'lastWeek': return t('ap_lastWeek');
      case 'thisMonth': return t('ap_thisMonth');
      case 'month': return t('ap_month', { m: monthLong(a.ym) });
      case 'quarter': return t('ap_quarter', { q: a.q, y: a.y });
      case 'year': return Number(a.y) === Number(IZ.ctx.asOf.slice(0, 4)) ? t('ap_thisYear') : t('ap_year', { y: a.y });
      case 'lastN': return t('ap_last_' + a.u, { n: a.n });
      case 'all': return t('ap_all');
      case 'xmas': return t('ap_xmas', { y: a.y });
      default: return IZ.f.range(p.from, p.to);
    }
  }
  function monthLong(k) {
    const [y, mo] = k.split('-').map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { month: 'long', year: 'numeric' });
  }
  /* Same range one year before, if there is data for it */
  function prevYear(p) {
    const from = D.addMonths(p.from, -12), to = D.addMonths(p.to, -12);
    return from >= IZ.ctx.start ? { from, to } : null;
  }

  /* ---------- Channel ---------- */
  function parseChannel(txt) {
    let ch = null, m;
    if ((m = txt.match(/\b(?:tienda online|venta online|ventas online|online|on line|web|internet|ecommerce|e commerce|pagina web)\b/))) ch = 'online';
    else if ((m = txt.match(/\b(?:tienda fisica|fisica|presencial|presenciales|mostrador|en el local|in store|in the shop|physical shop|physical store|brick)\b/))) ch = 'store';
    if (m) txt = (txt.slice(0, m.index) + ' ' + txt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    if (!ch && /\b(?:canal|canales|channel|channels)\b/.test(txt)) ch = null;
    return { ch, txt };
  }

  /* ---------- Entities ---------- */
  function parseEntities(txt) {
    const V = vocab();
    const toks = words(txt).filter((w) => !STOP.has(w));
    const st = toks.map(stem);
    const e = {};
    // SKU
    const sku = txt.match(/\b([a-z]{3}) ?(\d{4})\b/);
    if (sku) { const p = V.products.find((x) => x.sku === sku[1] + '-' + sku[2]); if (p) e.products = [p.id]; }
    // supplier: a distinctive token of its name
    const sup = V.suppliers.filter((s) => s.toks.some((w) => st.includes(w)));
    if (sup.length) e.supplier = sup.sort((a, b) => b.toks.filter((w) => st.includes(w)).length - a.toks.filter((w) => st.includes(w)).length)[0].id;
    // employee: first name (+ optional last name), only whole tokens
    const custWord = /\b(cliente|clienta|clientes|customer|customers)\b/.test(txt);
    const emp = custWord ? [] : V.employees.filter((x) => toks.includes(x.first));
    if (emp.length) e.employee = (emp.find((x) => x.last.some((l) => toks.includes(l))) || emp[0]).id;
    // content tokens (not intent/stop words, not numbers alone unless with units)
    const UNITS = /^(g|gr|kg|ml|cl|l|ud|uds|pcs|caps|unidades)$/;
    const content = st.filter((w, i) => !INTENT_WORDS.has(w) && !INTENT_WORDS.has(w + 's') && w.length > 1 && (!/^\d+$/.test(w) || UNITS.test(st[i + 1] || '')));
    e.content = content;
    // category
    const catHits = V.cats.map((c) => ({ c, n: content.filter((w) => c.toks.has(w)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    // product: AND match over the tokens the product vocabulary knows
    const known = content.filter((w) => V.pvoc.has(w) || [...V.pvoc].some((v) => v.length >= 5 && w.length >= 5 && (v.startsWith(w) || w.startsWith(v))));
    if (!e.products && known.length) {
      const has = (p, w) => p.toks.has(w) || [...p.toks].some((v) => v.length >= 5 && w.length >= 5 && (v.startsWith(w) || w.startsWith(v)));
      let cands = V.products.filter((p) => known.every((w) => has(p, w)));
      if (!cands.length && known.length > 1) {
        const scored = V.products.map((p) => ({ p, n: known.filter((w) => has(p, w)).length })).filter((x) => x.n >= Math.ceil(known.length / 2));
        const best = Math.max(0, ...scored.map((x) => x.n));
        cands = scored.filter((x) => x.n === best).map((x) => x.p);
      }
      // names that start with what was asked ("aceite de oliva…") beat names that only contain it ("bonito en aceite de oliva")
      // "aceite de oliva" → the oils, not "jabón DE aceite de oliva" or "bonito EN aceite": the word must not follow a preposition
      const PREP = new Set(['en', 'in', 'con', 'with', 'de', 'of', 'para', 'for', 'sin', 'al', 'a']);
      const lead = cands.filter((p) => p.seqs.some((T) => { const j = T.findIndex((w) => w === known[0] || (known[0].length >= 5 && w.startsWith(known[0]))); return j === 0 || (j > 0 && !PREP.has(T[j - 1])); }));
      if (lead.length) cands = lead;
      if (e.supplier) cands = cands.filter((p) => p.supplier_id === e.supplier).length ? cands.filter((p) => p.supplier_id === e.supplier) : cands;
      // a category word alone ("aceites", "quesos") → category, unless it narrows to few products
      const catOnly = catHits.length && known.every((w) => catHits[0].c.toks.has(w));
      if (cands.length && !(catOnly && cands.length > 6)) { e.products = cands.map((p) => p.id); e.productWords = toks.filter((w) => known.includes(stem(w))).join(' '); }
    }
    if (catHits.length && !e.products) e.category = catHits[0].c.id;
    // customer lookup: "cliente nombre apellido"
    e.customerWords = toks.filter((w) => w.length > 2);
    return e;
  }

  /* ---------- Intents ---------- */
  const INTENTS = [];
  IZ.ASK_INTENTS = INTENTS;
  /* def = { id, re: [regex], ent?: {kind: boost}, needs?: kind, run(q) } */
  IZ.askIntent = (def) => INTENTS.push(def);

  /* Keywords decide; entities only break ties. An intent with no keyword match can only win through the bare-entity default below. */
  function score(def, q) {
    let kw = 0;
    (def.re || []).forEach((re) => { if (re.test(q.norm)) kw++; });
    if (!kw) return -1;
    let s = kw * 2;
    if (def.not && def.not.some((re) => re.test(q.norm))) s -= 3;
    if (def.needs && !has(q, def.needs)) return -1;
    if (def.ent) Object.keys(def.ent).forEach((k) => { if (has(q, k)) s += def.ent[k]; });
    return s;
  }
  const has = (q, k) => (k === 'product' ? !!(q.e.products && q.e.products.length) : k === 'period' ? !!q.p : k === 'channel' ? !!q.ch : q.e[k] != null);

  /* ---------- Engine ---------- */
  function makeQuery(text, ctx) {
    const n0 = norm(text);
    const pr = parsePeriod(n0);
    const chn = parseChannel(pr.txt);
    const e = parseEntities(chn.txt);
    return { raw: text, norm: n0, rest: chn.txt, p: pr.p, ch: chn.ch, e, ctx: ctx || {} };
  }

  async function ask(text, ctx) {
    const q = makeQuery(text, ctx);
    const ranked = INTENTS.map((d) => ({ d, s: score(d, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    let def = ranked.length && ranked[0].s >= 2 ? ranked[0].d : null;
    const debug = ranked.slice(0, 4).map((x) => x.d.id + ':' + x.s);
    // follow-up: nothing but a period / channel / entity → reuse the last intent with the new filters
    const followUp = !def && ctx && ctx.intent && (q.p || q.ch || has(q, 'product') || has(q, 'category') || has(q, 'supplier') || has(q, 'employee'));
    if (followUp || (def && ctx && ctx.intent && /^(y|and|e)\b/.test(q.norm) && ranked[0].s < 4)) {
      const last = INTENTS.find((d) => d.id === ctx.intent);
      if (last) {
        def = last;
        const keep = ctx.q || {};
        if (!q.p && keep.p) q.p = keep.p;
        if (!q.ch && keep.ch && !q.p) q.ch = keep.ch;
        const KIND = { products: 'product', category: 'category', supplier: 'supplier', employee: 'employee' };
        const fresh = Object.keys(KIND).filter((k) => q.e[k] != null);
        const newEnt = fresh.length > 0;
        // a new entity the last intent cannot use ("¿y la miel?" after "qué reponer") → treat as a fresh question
        if (newEnt && fresh.some((k) => !(last.ent && last.ent[KIND[k]] != null) && last.needs !== KIND[k])) def = null;
        if (def && !newEnt) ['products', 'category', 'supplier', 'employee'].forEach((k) => { if (keep.e && keep.e[k] != null) q.e[k] = keep.e[k]; });
        if (def && last.needs && !has(q, last.needs)) def = null;
      }
    }
    // bare entity → sensible default
    if (!def) {
      if (has(q, 'product')) def = INTENTS.find((d) => d.id === 'stock_product');
      else if (has(q, 'supplier')) def = INTENTS.find((d) => d.id === 'supplier_info');
      else if (has(q, 'employee')) def = INTENTS.find((d) => d.id === 'employee_info');
      else if (has(q, 'category')) def = INTENTS.find((d) => d.id === 'sales');
    }
    if (!def) return notUnderstood(q);
    const A = answer(q);
    try { await def.run(q, A); } catch (err) { console.error(err); return { ok: false, text: t('a_error'), sql: A.sql, ctx: ctx || {} }; }
    A.text = A.text.replace(/^(\**)([a-záéíóúñ¿])/, (m, b, c) => b + c.toUpperCase());
    A.ctx = { intent: def.id, q: { p: q.p, ch: q.ch, e: { products: q.e.products, category: q.e.category, supplier: q.e.supplier, employee: q.e.employee } } };
    A.intent = def.id;
    A.debug = debug;
    return A;
  }

  /* Answer builder handed to each intent */
  function answer(q) {
    const A = { ok: true, text: '', sql: [], actions: [] };
    A.Q = (sql, params) => { A.sql.push({ sql: sql.replace(/\s+/g, ' ').trim(), params: params || [] }); return IZ.q(sql, params || []); };
    A.Q1 = (sql, params) => A.Q(sql, params)[0] || {};
    A.V = (sql, params) => { const r = A.Q1(sql, params); const k = Object.keys(r)[0]; return k ? r[k] : null; };
    A.period = (dflt) => q.p || defaultPeriod(dflt || '30d');
    A.chanSql = (alias) => (q.ch ? { sql: ' AND ' + (alias ? alias + '.' : '') + 'channel = ? ', p: [q.ch] } : { sql: '', p: [] });
    A.chanTxt = () => (q.ch ? ' ' + t('a_inCh_' + q.ch) : '');
    return A;
  }

  function notUnderstood(q) {
    const lang = IZ.lang;
    const qt = new Set(words(q.norm).filter((w) => !STOP.has(w)).map(stem));
    const ex = [];
    INTENTS.forEach((d) => (d.examples || []).forEach((k) => { const s = t(k); const w = words(norm(s)).filter((x) => !STOP.has(x)).map(stem); ex.push({ s, n: w.filter((x) => qt.has(x)).length / Math.sqrt(w.length || 1) }); }));
    const top = ex.sort((a, b) => b.n - a.n).filter((x, i, arr) => arr.findIndex((y) => y.s === x.s) === i).slice(0, 3).map((x) => x.s);
    return { ok: false, text: t('a_notUnderstood'), suggest: top.length ? top : [t('aq_stock_low'), t('aq_sales'), t('aq_top')], link: { view: 'sql', label: t('a_openSqlConsole') }, sql: [], ctx: q.ctx, lang };
  }

  /* Inline params for display / the SQL console */
  function inlineSql(sql, params) {
    let i = 0;
    return sql.replace(/\?/g, () => { const v = params[i++]; return typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'"; });
  }

  IZ.assistant = {
    engine: { name: 'rules', ask },
    ask(text, ctx) { return this.engine.ask(text, ctx); },
    setEngine(e) { this.engine = e; },
    inlineSql,
    // exposed for tests and intents
    _: { norm, stem, parsePeriod, parseChannel, parseEntities, periodText, prevYear, defaultPeriod, makeQuery, vocab }
  };
})(window);
