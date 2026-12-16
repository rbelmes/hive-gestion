// Cover flow: Hive brand → choose shop → Izadi app → "Cambiar" back to the picker. Screenshots to /tmp/izadi-shots.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + '/playwright');
const base = process.argv[2] || 'http://localhost:8080/', out = '/tmp/izadi-shots';
const b = await chromium.launch(); const errors = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
for (const [w, h, n] of [[1440, 900, 'desk'], [390, 844, 'mob']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}/cover-${n}.png` });
  await p.click('#enter'); await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/pick-${n}.png` });
  ok(await p.isVisible('#shop-izadi'), n + ' picker visible');
  await p.click('#shop-izadi');
  await p.waitForSelector('#app:not([hidden])', { timeout: 120000 }); await p.waitForTimeout(1500);
  ok(await p.isHidden('#cover') || (await p.evaluate(() => getComputedStyle(document.getElementById('cover')).opacity)) === '0', n + ' app opened');
  if (n === 'desk') {
    await p.screenshot({ path: `${out}/app-${n}.png` });
    await p.click('#tenant'); await p.waitForTimeout(800);
    ok(await p.isVisible('#step-pick') && await p.isHidden('#app'), 'switch returns to picker');
    await p.click('#shop-izadi'); await p.waitForTimeout(800);
    ok(await p.isVisible('#app'), 're-enter Izadi');
  }
  await p.close();
}
console.log('errors', errors); await b.close();
