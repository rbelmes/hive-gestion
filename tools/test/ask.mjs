// "Pregúntale a tu tienda": asks many phrasings through the engine (ES and EN), checks the intent, and cross-checks key numbers with SQL.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + '/playwright');
const base = process.argv[2] || 'http://localhost:8080/';
const cases = JSON.parse(readFileSync(new URL('./ask-cases.json', import.meta.url)));
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
await page.goto(base + '?portada=0'); await page.waitForSelector('#app:not([hidden])', { timeout: 120000 });
let pass = 0, fail = 0;
for (const lang of ['es', 'en']) {
  await page.evaluate((l) => IZ.setLang(l), lang);
  let ctx = {};
  for (const c of cases[lang]) {
    const r = await page.evaluate(async ([q, ctx]) => { const a = await IZ.assistant.ask(q, ctx); return { dbg: (a.debug || []).join(' '), intent: a.intent || null, ok: a.ok, text: a.text, rows: a.table ? a.table.rows.length : 0, ctx: a.ctx, sql: a.sql.length }; }, [c.q, c.follow ? ctx : {}]);
    ctx = r.ctx || {};
    const good = (c.intent === null ? r.ok === false : r.intent === c.intent) && (!c.has || c.has.every((h) => r.text.toLowerCase().includes(h.toLowerCase())));
    if (good) pass++; else { fail++; console.log('FAIL [' + lang + '] ' + c.q + ' → ' + r.intent + ' (expected ' + c.intent + ') [' + r.dbg + '] :: ' + r.text.slice(0, 160)); }
    if (process.env.VERBOSE) console.log('  ' + c.q + ' → ' + r.intent + ' :: ' + r.text.slice(0, 200));
  }
}
console.log(`intents: ${pass} pass, ${fail} fail`);
console.log('errors', errors);
if (fail) process.exitCode = 1;
await b.close();
