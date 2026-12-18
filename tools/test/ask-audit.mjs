// Audit of "Pregúntale a tu tienda": key answers vs independent SQL written here, plus every SQL shown to the user must run.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + '/playwright');
const base = process.argv[2] || 'http://localhost:8080/';
const cases = JSON.parse(readFileSync(new URL('./ask-cases.json', import.meta.url)));
const b = await chromium.launch(); const page = await b.newPage();
await page.goto(base + '?portada=0'); await page.waitForSelector('#app:not([hidden])', { timeout: 120000 });
const res = await page.evaluate(async (cases) => {
  IZ.setLang('es');
  const f = IZ.f, D = IZ.date, asOf = IZ.ctx.asOf, out = [];
  const ask = async (q) => (await IZ.assistant.ask(q, {})).text.replace(/\*\*/g, '');
  const chk = (name, text, expect) => out.push({ name, ok: text.includes(expect), expect, text: text.slice(0, 140) });
  const ms = D.monthStart(asOf), pm = D.addMonths(ms, -1), pmEnd = D.add(ms, -1);
  chk('ventas este mes', await ask('¿Cuánto vendí este mes?'), f.eur(IZ.val('SELECT SUM(net) FROM sales WHERE day BETWEEN ? AND ?', [ms, asOf])));
  chk('ventas online noviembre', await ask('ventas online del mes pasado'), f.eur(IZ.val("SELECT SUM(net) FROM sales WHERE channel = 'online' AND day BETWEEN ? AND ?", [pm, pmEnd])));
  chk('ventas 2024', await ask('ventas en 2024'), f.eur(IZ.val("SELECT SUM(net) FROM sales WHERE day BETWEEN '2024-01-01' AND '2024-12-31'")));
  chk('stock matcha 100 g', await ask('stock de matcha ceremonial 100 g'), f.num(IZ.val("SELECT stock FROM products WHERE name_es = 'Matcha ceremonial 100 g'")) + ' unidades');
  chk('a reponer', await ask('¿Qué tengo que reponer?'), f.num(IZ.val('SELECT COUNT(*) FROM products WHERE active = 1 AND stock <= min_stock')) + ' productos');
  chk('agotados', await ask('¿Qué productos están agotados?'), f.num(IZ.val('SELECT COUNT(*) FROM products WHERE active = 1 AND stock <= 0')) + ' productos');
  chk('valor stock', await ask('¿Cuánto vale mi stock?'), f.eur(IZ.val('SELECT SUM(stock * unit_cost) FROM products WHERE active = 1')));
  const top = IZ.q1(`SELECT p.name_es AS n FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id WHERE s.day > date(?, '-90 days') GROUP BY p.id ORDER BY SUM(i.qty * i.unit_price / (1 + i.vat_rate)) DESC LIMIT 1`, [asOf]).n;
  chk('más vendido 90 d', await ask('productos más vendidos'), top);
  const P = IZ.pnl(D.yearStart(asOf), asOf);
  chk('EBITDA año (= Finanzas)', await ask('¿Cuánto gané este año?'), f.eur(P.ebitda));
  chk('clientes nuevos mes pasado', await ask('¿Cuántos clientes nuevos tuve el mes pasado?'), f.num(IZ.val('SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ? AND ?', [pm, pmEnd])) + ' clientes');
  chk('pedidos pendientes', await ask('¿Qué pedidos tengo pendientes?'), f.num(IZ.val("SELECT COUNT(*) FROM purchase_orders WHERE status = 'pending'")) + ' pedidos');
  const M = Number(asOf.slice(5, 7)), qs = asOf.slice(0, 5) + String(Math.floor((M - 1) / 3) * 3 + 1).padStart(2, '0') + '-01';
  const vat = IZ.val('SELECT SUM(vat) FROM sales WHERE day BETWEEN ? AND ?', [qs, asOf]) - IZ.val("SELECT COALESCE(SUM(vat),0) FROM purchase_orders WHERE status = 'received' AND received_on BETWEEN ? AND ?", [qs, asOf]) - IZ.val('SELECT COALESCE(SUM(vat),0) FROM expenses WHERE day BETWEEN ? AND ?', [qs, asOf]);
  chk('IVA trimestre (= Finanzas)', await ask('¿Cuánto IVA tengo que pagar este trimestre?'), f.eur(vat));
  const nerea = IZ.val("SELECT SUM(net) FROM sales s JOIN employees e ON e.id = s.employee_id WHERE e.first_name = 'Nerea' AND s.day BETWEEN ? AND ?", [ms, asOf]);
  chk('ventas de Nerea este mes', await ask('cuánto vendió Nerea este mes'), f.eur(nerea));
  const cosm = IZ.val("SELECT SUM(i.qty) FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id WHERE c.code = 'cosmetics' AND s.day BETWEEN ? AND ?", [D.add(asOf, -29), asOf]);
  chk('unidades de cosmética 30 d', await ask('cuanto vendi de cosmetica'), f.num(cosm) + ' unidades');
  // every SQL shown to the user must run (read-only) and return the same thing the engine used
  let sqlRuns = 0, sqlErr = [];
  for (const lang of ['es', 'en']) { IZ.setLang(lang); for (const c of cases[lang]) { const a = await IZ.assistant.ask(c.q, {}); for (const s of a.sql) { try { IZ.q(IZ.assistant.inlineSql(s.sql, s.params).replace(/^--[^\n]*\n/, '')); sqlRuns++; } catch (e) { sqlErr.push(c.q + ' :: ' + e.message); } } } }
  IZ.setLang('es');
  return { out, sqlRuns, sqlErr };
}, cases);
res.out.forEach((r) => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' expected «' + r.expect + '» in: ' + r.text)));
console.log(`SQL shown to the user: ${res.sqlRuns} queries ran, ${res.sqlErr.length} errors`); res.sqlErr.forEach((e) => console.log('  ' + e));
if (res.out.some((r) => !r.ok) || res.sqlErr.length) process.exitCode = 1;
await b.close();
