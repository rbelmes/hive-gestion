// Smoke test: opens every section in ES and EN, records console errors, missing translations and screenshots.
// Usage: node tools/test/smoke.mjs [baseUrl] [outDir]
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + '/playwright');
const base = process.argv[2] || 'http://localhost:8080/';
const out = process.argv[3] || '/tmp/izadi-shots';
import fs from 'fs'; fs.mkdirSync(out, { recursive: true });
const views = ['home', 'sales', 'stock', 'suppliers', 'customers', 'marketing', 'team', 'finance', 'insights', 'ask', 'sql'];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const t0 = Date.now();
await page.goto(base + '?portada=0', { waitUntil: 'load' });
await page.waitForSelector('#app:not([hidden])', { timeout: 120000 });
console.log('boot ms', Date.now() - t0);
for (const lang of ['es', 'en']) {
  if (lang === 'en') { await page.click('.top .lang-toggle, .top button[aria-label*="idioma"], .top button:has-text("EN")'); }
  for (const v of views) {
    await page.evaluate((v) => { location.hash = '#/' + v; }, v);
    await page.waitForTimeout(250);
    await page.evaluate(() => IZ.refresh());
    await page.waitForTimeout(900);
    const ms = await page.evaluate(() => IZ.lastRenderMs);
    const errBox = await page.$$eval('.card.err', (n) => n.map((x) => x.textContent));
    console.log(lang, v, 'render ms', ms, errBox.length ? errBox : '');
    await page.screenshot({ path: `${out}/${lang}-${v}.png`, fullPage: true });
  }
}
console.log('missing i18n', await page.evaluate(() => [...IZ.missing]));
console.log('errors', errors.slice(0, 30));
await browser.close();
