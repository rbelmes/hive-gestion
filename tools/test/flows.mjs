// Functional test of the write flows through the real UI, plus persistence after reload.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + '/playwright');
const base = process.argv[2] || 'http://localhost:8080/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
await page.goto(base + '?portada=0');
await page.waitForSelector('#app:not([hidden])', { timeout: 120000 });

// 1. Register a sale through the form
const pid = await page.evaluate(() => IZ.val("SELECT id FROM products WHERE active = 1 AND stock > 5 AND sku = 'ACE-0002'"));
const before = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
const salesBefore = await page.evaluate(() => IZ.val('SELECT COUNT(*) FROM sales'));
await page.evaluate(() => { location.hash = '#/sales'; });
await page.click('text=Registrar venta');
await page.fill('input[placeholder^="Buscar producto"]', 'ACE-0002');
await page.waitForSelector('.search-results button');
await page.click('.search-results button');
await page.fill('.lines-tbl input', '3');
await page.click('.modal-f >> text=Guardar venta');
await page.waitForTimeout(400);
const after = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
ok(after === before - 3, `sale lowers stock ${before} -> ${after}`);
ok((await page.evaluate(() => IZ.val('SELECT COUNT(*) FROM sales'))) === salesBefore + 1, 'sale row inserted');
const last = await page.evaluate(() => IZ.q1('SELECT s.total, s.net, s.vat, (SELECT SUM(qty*unit_price) FROM sale_items WHERE sale_id = s.id) AS lines FROM sales s ORDER BY id DESC LIMIT 1'));
ok(Math.abs(last.total - last.lines) < 0.01 && Math.abs(last.total - last.net - last.vat) < 0.01, 'sale totals consistent ' + JSON.stringify(last));

// 2. Oversell is blocked
await page.click('text=Registrar venta');
await page.fill('input[placeholder^="Buscar producto"]', 'ACE-0002');
await page.waitForSelector('.search-results button');
await page.click('.search-results button');
await page.fill('.lines-tbl input', '99999');
await page.locator('.lines-tbl input').dispatchEvent('change');
const capped = await page.inputValue('.lines-tbl input');
const warn = await page.textContent('.modal-f .err');
ok(Number(capped) === after && /stock/.test(warn), 'oversell capped to stock: ' + capped + ' · ' + warn);
await page.keyboard.press('Escape');

// 3. Stock adjustment (waste of 2)
await page.evaluate(() => { location.hash = '#/stock'; });
await page.waitForTimeout(300);
const s3 = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
await page.evaluate((id) => IZ.openAdjust(id), pid);
await page.selectOption('.modal select >> nth=0', 'waste');
await page.fill('.modal input[type=number]', '-2');
await page.click('.modal-f >> text=Guardar');
await page.waitForTimeout(300);
const s4 = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
ok(s4 === s3 - 2, `adjustment ${s3} -> ${s4}`);
ok((await page.evaluate((id) => IZ.val("SELECT COUNT(*) FROM stock_movements WHERE product_id = ? AND type = 'waste' AND qty = -2", [id]), pid)) >= 1, 'movement recorded');

// 4. New product
await page.click('text=Nuevo producto');
const inputs = page.locator('.modal input');
await inputs.nth(0).fill('Kombucha de manzana y menta');
await inputs.nth(1).fill('Apple & mint kombucha');
await inputs.nth(2).fill('1.60');
await inputs.nth(3).fill('3.49');
await inputs.nth(4).fill('24');
await page.click('.modal-f >> text=Guardar');
await page.waitForTimeout(300);
const np = await page.evaluate(() => IZ.q1("SELECT sku, stock, price FROM products WHERE name_es = 'Kombucha de manzana y menta'"));
ok(np.sku && np.stock === 24, 'product created ' + JSON.stringify(np));

// 5. Purchase order: create and receive
await page.evaluate(() => { location.hash = '#/suppliers'; });
await page.waitForTimeout(300);
const supId = await page.evaluate((id) => IZ.val('SELECT supplier_id FROM products WHERE id = ?', [id]), pid);
await page.evaluate(([s, id]) => IZ.openPOForm(s, [{ id, qty: 12 }]), [supId, pid]);
await page.click('.modal-f >> text=Crear pedido');
await page.waitForTimeout(300);
const po = await page.evaluate(() => IZ.q1("SELECT id, status, total FROM purchase_orders ORDER BY id DESC LIMIT 1"));
ok(po.status === 'pending' && po.total > 0, 'PO created ' + JSON.stringify(po));
const s5 = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
await page.evaluate((id) => IZ.receivePO(id), po.id);
const s6 = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
ok(s6 === s5 + 12, `PO received raises stock ${s5} -> ${s6}`);

// 6. SQL console: read-only guard, then a read query
await page.evaluate(() => { location.hash = '#/sql'; });
await page.waitForFunction(() => document.querySelector('.sql-msg') && document.querySelector('.sql-msg').textContent.length > 0);
await page.fill('textarea.code', "DELETE FROM sales");
await page.getByRole('button', { name: 'Ejecutar', exact: true }).click();
const ro = await page.textContent('.sql-msg'); const nS = await page.evaluate(() => IZ.val('SELECT COUNT(*) FROM sales'));
ok(/solo lectura/.test(ro) && nS > 1000, 'write blocked in read-only mode: ' + ro + ' · sales ' + nS);
await page.fill('textarea.code', "SELECT COUNT(*) AS n FROM sales -- DELETE in a comment is fine");
await page.getByRole('button', { name: 'Ejecutar', exact: true }).click();
ok(/filas/.test(await page.textContent('.sql-msg')), 'read query runs: ' + await page.textContent('.sql-msg'));
for (const name of ['Ventas por mes y canal', 'Top productos 90 días', 'Qué reponer', 'Cohortes de clientes', 'Tickets por día y hora', 'Puntualidad proveedores', 'ROAS por campaña', 'Productos que se compran juntos', 'Resultados por año', 'Funciones de ventana']) {
  await page.click('.examples >> text=' + name);
  const m = await page.textContent('.sql-msg');
  ok(/filas/.test(m), 'example "' + name + '": ' + m);
}

// 7. Persistence: reload and check the changes are still there
const finalStock = s6;
await page.waitForTimeout(800);
await page.reload();
await page.waitForSelector('#app:not([hidden])', { timeout: 120000 });
const reloaded = await page.evaluate((id) => IZ.val('SELECT stock FROM products WHERE id = ?', [id]), pid);
ok(reloaded === finalStock, `persisted after reload: ${reloaded}`);
ok((await page.evaluate(() => IZ.val("SELECT COUNT(*) FROM products WHERE name_es = 'Kombucha de manzana y menta'"))) === 1, 'new product persisted');
console.log('errors', errors);
await browser.close();
