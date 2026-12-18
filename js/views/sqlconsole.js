/* Hive Gestión · Consulta SQL: free SQL over the whole database (SQLite dialect), schema browser,
   example queries, CSV export. Read-only by default; write mode must be switched on explicitly. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f;
  let lastSql = null, allowWrite = false;

  IZ.SQL_EXAMPLES = [
    ['ex_monthly', `-- Ventas netas y margen por mes y canal
SELECT substr(day, 1, 7) AS mes, channel AS canal,
       COUNT(*) AS tickets, ROUND(SUM(net), 2) AS ventas_netas,
       ROUND(100.0 * (SUM(net) - SUM(cost)) / SUM(net), 1) AS margen_pct
FROM sales
GROUP BY mes, canal
ORDER BY mes DESC, canal
LIMIT 24;`],
    ['ex_topProducts', `-- Top 15 productos por ventas netas en los últimos 90 días
SELECT p.sku, p.name_es AS producto, c.name_es AS categoria,
       SUM(i.qty) AS unidades,
       ROUND(SUM(i.qty * i.unit_price / (1 + i.vat_rate)), 2) AS ventas_netas
FROM sale_items i
JOIN sales s ON s.id = i.sale_id
JOIN products p ON p.id = i.product_id
JOIN categories c ON c.id = p.category_id
WHERE s.day >= date((SELECT value FROM meta WHERE key = 'as_of'), '-89 days')
GROUP BY p.id
ORDER BY ventas_netas DESC
LIMIT 15;`],
    ['ex_reorder', `-- Productos por debajo del stock mínimo y a quién pedirlos
SELECT p.sku, p.name_es AS producto, p.stock, p.min_stock,
       p.reorder_qty AS pedir, su.name AS proveedor, su.lead_time_days AS plazo_dias
FROM products p
JOIN suppliers su ON su.id = p.supplier_id
WHERE p.active = 1 AND p.stock <= p.min_stock
ORDER BY p.stock * 1.0 / p.min_stock, su.name;`],
    ['ex_cohort', `-- Cohortes: clientes nuevos por mes y cuántos volvieron a comprar
WITH first AS (
  SELECT customer_id, MIN(day) AS first_day, COUNT(*) AS orders
  FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id
)
SELECT substr(first_day, 1, 7) AS cohorte,
       COUNT(*) AS clientes_nuevos,
       SUM(orders >= 2) AS repitieron,
       ROUND(100.0 * SUM(orders >= 2) / COUNT(*), 1) AS repeticion_pct
FROM first
GROUP BY cohorte
ORDER BY cohorte DESC
LIMIT 18;`],
    ['ex_hours', `-- Tickets medios por día de la semana y hora en tienda
SELECT CASE strftime('%w', day) WHEN '1' THEN '1 lun' WHEN '2' THEN '2 mar' WHEN '3' THEN '3 mié'
         WHEN '4' THEN '4 jue' WHEN '5' THEN '5 vie' WHEN '6' THEN '6 sáb' ELSE '7 dom' END AS dia,
       hour AS hora,
       ROUND(COUNT(*) * 1.0 / COUNT(DISTINCT day), 1) AS tickets_medios
FROM sales
WHERE channel = 'store'
GROUP BY dia, hora
ORDER BY dia, hora;`],
    ['ex_suppliers', `-- Puntualidad de proveedores en los últimos 12 meses
SELECT su.name AS proveedor, COUNT(*) AS pedidos,
       ROUND(100.0 * SUM(po.received_on <= po.expected_on) / COUNT(*), 1) AS a_tiempo_pct,
       ROUND(AVG(julianday(po.received_on) - julianday(po.ordered_on)), 1) AS plazo_real,
       su.lead_time_days AS plazo_prometido
FROM purchase_orders po
JOIN suppliers su ON su.id = po.supplier_id
WHERE po.status = 'received'
  AND po.ordered_on >= date((SELECT value FROM meta WHERE key = 'as_of'), '-365 days')
GROUP BY su.id
ORDER BY a_tiempo_pct;`],
    ['ex_roas', `-- Retorno de cada campaña (ROAS = ventas atribuidas / gasto)
SELECT ca.name_es AS campana, ca.channel AS canal, ca.spend AS gasto,
       COUNT(s.id) AS pedidos, ROUND(SUM(s.total), 2) AS ventas,
       ROUND(SUM(s.total) / ca.spend, 2) AS roas
FROM campaigns ca
LEFT JOIN sales s ON s.campaign_id = ca.id
WHERE ca.spend > 0
GROUP BY ca.id
ORDER BY roas DESC;`],
    ['ex_basket', `-- Productos que más se compran juntos (cesta de la compra)
SELECT a.product_id AS id_a, b.product_id AS id_b,
       pa.name_es AS producto_a, pb.name_es AS producto_b, COUNT(*) AS veces
FROM sale_items a
JOIN sale_items b ON b.sale_id = a.sale_id AND b.product_id > a.product_id
JOIN products pa ON pa.id = a.product_id
JOIN products pb ON pb.id = b.product_id
WHERE a.sale_id > (SELECT MAX(id) - 20000 FROM sales)
GROUP BY a.product_id, b.product_id
ORDER BY veces DESC
LIMIT 15;`],
    ['ex_pnl', `-- Cuenta de resultados por año (ventas, margen, gastos, EBITDA)
WITH v AS (SELECT substr(day,1,4) AS y, SUM(net) AS ventas, SUM(net) - SUM(cost) AS margen FROM sales GROUP BY 1),
     g AS (SELECT substr(day,1,4) AS y, SUM(net) AS gastos FROM expenses GROUP BY 1)
SELECT v.y AS anio, ROUND(ventas) AS ventas_netas, ROUND(margen) AS margen_bruto,
       ROUND(gastos) AS gastos_operativos, ROUND(margen - gastos) AS ebitda,
       ROUND(100.0 * (margen - gastos) / ventas, 1) AS ebitda_pct
FROM v JOIN g ON g.y = v.y ORDER BY anio;`],
    ['ex_window', `-- Funciones de ventana: ventas mensuales, acumulado anual y variación interanual
WITH m AS (SELECT substr(day,1,7) AS mes, SUM(net) AS ventas FROM sales GROUP BY 1)
SELECT mes, ROUND(ventas) AS ventas,
       ROUND(SUM(ventas) OVER (PARTITION BY substr(mes,1,4) ORDER BY mes)) AS acumulado_anio,
       ROUND(100.0 * (ventas / LAG(ventas, 12) OVER (ORDER BY mes) - 1), 1) AS var_interanual_pct
FROM m ORDER BY mes DESC LIMIT 24;`]
  ];

  /* Open the console with a query already written (used by «Pregúntale a tu tienda») */
  IZ.sqlOpen = function (sql) { lastSql = sql; if (location.hash === '#/sql') IZ.refresh(); else location.hash = '#/sql'; };

  IZ.views.sql = {
    filters: false,
    sub: () => t('sqlSub'),
    render(box) {
      const tables = IZ.q("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name");
      const schema = el('div', { class: 'schema' });
      const editor = el('textarea', { class: 'code', spellcheck: 'false', 'aria-label': t('sqlEditor') });
      editor.value = lastSql || IZ.SQL_EXAMPLES[0][1];
      tables.forEach((tb) => {
        const cols = IZ.q('SELECT name, type FROM pragma_table_info(?)', [tb.name]);
        const n = tb.type === 'table' ? IZ.val('SELECT COUNT(*) FROM "' + tb.name.replace(/"/g, '') + '"') : null;
        const d = el('details', null, [
          el('summary', null, [el('b', { text: tb.name }), el('span', { text: tb.type === 'view' ? t('view') : f.numK(n) + ' ' + t('rowsShort') })]),
          el('p', { class: 'muted', style: { margin: '4px 0 0 8px' }, text: t('tbl_' + tb.name) }),
          el('ul', null, cols.map((c) => el('li', { title: t('insertColumn'), onclick: () => insertAtCursor(editor, c.name) }, [el('span', { text: c.name }), el('em', { text: c.type || '' })])))
        ]);
        schema.appendChild(d);
      });
      const msg = el('div', { class: 'sql-msg' });
      const result = el('div');
      const writeChk = el('input', { type: 'checkbox', id: 'sql-write' });
      writeChk.checked = allowWrite;
      writeChk.addEventListener('change', () => { allowWrite = writeChk.checked; });
      const run = () => runSql(editor.value, msg, result);
      editor.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
        if (e.key === 'Tab') { e.preventDefault(); insertAtCursor(editor, '  '); }
      });
      const ex = el('div', { class: 'examples' }, IZ.SQL_EXAMPLES.map((x) => IZ.btn(t(x[0]), { sm: true, onclick: () => { editor.value = x[1]; run(); } })));
      const right = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: '0' } }, [
        IZ.card(t('examples'), t('examplesSub'), ex),
        IZ.card(t('sqlEditor'), t('sqlEditorSub'), el('div', null, [
          editor,
          el('div', { class: 'toolbar', style: { marginTop: '10px' } }, [
            IZ.btn(t('runQuery'), { kind: 'primary', icon: 'play', onclick: run }),
            el('label', { class: 'small muted', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, [writeChk, t('allowWrite')]),
            el('span', { class: 'grow' }), msg
          ])
        ])),
        result
      ]);
      box.appendChild(el('div', { class: 'sql-wrap' }, [IZ.card(t('schema'), t('schemaSub'), schema), right]));
      run();
    }
  };

  function insertAtCursor(ta, text) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
    ta.selectionStart = ta.selectionEnd = s + text.length;
    ta.focus();
  }
  /* Strip comments and string literals, then look for statements that change data. */
  function isWrite(sql) {
    const clean = sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""');
    return /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA\s+\w+\s*=|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(clean);
  }
  function runSql(sql, msg, result) {
    lastSql = sql;
    msg.className = 'sql-msg';
    IZ.clear(result);
    if (!sql.trim()) return;
    const writes = isWrite(sql);
    if (writes && !allowWrite) { msg.className = 'sql-msg bad'; msg.textContent = t('sqlReadOnly'); return; }
    const t0 = performance.now();
    let res;
    try { res = IZ.execRaw(sql); } catch (e) { msg.className = 'sql-msg bad'; msg.textContent = t('sqlError') + ': ' + e.message; return; }
    const ms = Math.round(performance.now() - t0);
    if (writes) { IZ.journalRaw(sql); IZ.emit('data'); }
    if (!res.length) { msg.textContent = t('sqlOk', { ms }) + (writes ? ' · ' + t('sqlSavedWrite') : ''); return; }
    const last = res[res.length - 1];
    const shown = last.values.slice(0, 1000);
    msg.textContent = t('sqlRows', { n: f.num(last.values.length), ms }) + (last.values.length > 1000 ? ' · ' + t('sqlFirst1000') : '');
    const rows = shown.map((v) => { const o = {}; last.columns.forEach((c, i) => { o['c' + i] = v[i]; }); return o; });
    const table = IZ.table({ rows, pageSize: 25, maxHeight: true, columns: last.columns.map((c, i) => ({ key: 'c' + i, label: c, num: shown.length && typeof shown[0][i] === 'number', fmt: (v) => (v == null ? 'NULL' : typeof v === 'number' && !Number.isInteger(v) ? String(Math.round(v * 10000) / 10000) : v instanceof Uint8Array ? '[blob]' : String(v)) })) });
    result.appendChild(IZ.card(t('result'), '', table, IZ.btn(t('exportCsv'), { sm: true, icon: 'download', onclick: () => IZ.downloadCSV('izadi-consulta.csv', last.columns, last.values) })));
  }
})(window);
