# CLAUDE.md · Hive Gestión (plataforma de gestión para pymes; demo con la tienda Izadi)

Contexto para cualquier sesión nueva. Leer entero antes de tocar código.

## Qué es
Demo de portfolio de Rama (cuenta GitHub `rbelmes`). **Hive Gestión** = la plataforma (misma marca que la demo de RRHH Hive: logo de tres hexágonos, azul pizarra #5b8def sobre grafito, «HIVE» espaciado + sección). **Izadi** = la empresa/tienda ficticia (gourmet natural y ecológica, Bilbao, física + online, ~15 empleados). El dueño entra en Hive, elige negocio y la demo abre Izadi. Todo es ficticio y generado por código; nunca usar datos reales.
- Repo previsto: `rbelmes/hive-gestion`. Pages desde `main` / `(root)` → https://rbelmes.github.io/hive-gestion/
- Portada (marca Hive, video de colmena) → «Entrar» → pantalla «Elige tu negocio»: Izadi (activa), «Izadi Donostia» (próximamente, 2027) y «Añadir negocio» (no disponible). Dentro: barra lateral con Hive arriba y botón de tienda «Izadi · Cambiar» que vuelve al selector. Dentro de la tienda se mantiene el tema verde de Izadi (tema por negocio).
- Solo hay datos para Izadi. Las claves de almacenamiento siguen siendo `izadi_*` (son de la tienda).
- Un solo perfil (el dueño). UI en ES/EN; código y comentarios en inglés. Moneda EUR, formato es-ES / en-GB.
- Nombres descartados por chocar con marcas reales: Brezo, Haritz, Garoa, Itsarri/ultramarinos (cambio de concepto). 2026-12-15: Rama aclaró que Izadi es la empresa, no la plataforma → plataforma = Hive.

## Arquitectura
- HTML/CSS/JS plano, sin build. Todo cuelga del global `IZ`. Orden de carga en `index.html` (vendor → core → i18n → catalog → seed → db → ui → charts → views/common → vistas → app).
- **Base de datos:** sql.js 1.17 (SQLite WASM) en `js/vendor/`. `js/seed.js` define `IZ.SCHEMA` (tablas, índices y vistas `v_sale_lines`, `v_stock`, `v_monthly_sales`) y `IZ.generateDatabase(SQL, {asOf, seed, onProgress})`, con PRNG mulberry32 y semilla 20261215. `as_of` = fecha de la primera visita (se guarda en `meta`).
- **Persistencia:** `js/db.js` guarda un snapshot en IndexedDB (`izadi_db_v1:snapshot`) y un diario de escrituras (`…:journal`) que se reaplica al abrir. Toda escritura pasa por `IZ.write(stmts)` (transacción + diario + evento `data`). Los IDs siempre explícitos con `IZ.nextId(table)` para que el diario sea determinista. `IZ.db.reset()` borra todo.
- **Memo:** `IZ.memo(key, fn)` cachea por revisión de datos (`IZ.rev`) e idioma.
- **Router:** hash `#/home|sales|stock|suppliers|customers|marketing|team|finance|insights|sql`. Cada vista en `js/views/*.js` registra `IZ.views.x = {render(box), sub(), filters?, channel?}`.
- **Filtros globales:** período (30d, 90d, mtd, ytd, 12m por defecto, ly, all) y canal (all/store/online) en `sessionStorage`. Comparación = mismo rango −12 meses. Granularidad: día ≤35 d, semana ≤120 d, mes si no.
- **i18n:** `IZ.t(key, vars)` con variantes `_one`. Diccionarios en `js/i18n.js`. Las claves que faltan se acumulan en `IZ.missing` (la prueba smoke las lista).
- **Gráficos:** ECharts 5.6 vía `js/charts.js` (`line`, `bar`, `hbar`, `heat`, `share`). Paleta categórica validada (skill dataviz, modo claro, CVD peor ΔE 15,5) en orden fijo: `#2e8b57 #3b7dd8 #e07a2e #b4588f #c99a06 #00a3a3 #7a5cd6 #d64545`. Año anterior en gris `#b9b3a6`. Estados: bien `#0aac23`, atención `#fbb315`, mal `#dc3c3d`. Rankings siempre en barras horizontales con alto por fila (las etiquetas no se pisan); en pantallas <480 px se recortan a 16 caracteres (nombre completo en el tooltip).
- **Reglas de negocio:** `IZ.RULES` en `js/views/common.js` (sobrestock 120 d, sin ventas 90 d, margen bajo 25 %, puntualidad mínima 80 %, ROAS 2/5, caída ventas −5 %, subida gastos +15 %, coste personal máx. 30 %). Recomendaciones en `js/views/insights.js` (13 reglas + semáforo de 8 KPI).
- **Seguridad:** sin claves ni servidor. Texto siempre por `textContent` (`IZ.el`). La consola SQL es de solo lectura salvo que se marque «Permitir cambios»; los cambios por SQL también van al diario.

## Pregúntale a tu tienda (v1.2, 2026-12-18)
- Pestaña `#/ask` debajo de Recomendaciones (`js/views/ask.js`). Rama pidió demo SIMULADA, sin IA ni servidor; el motor debe poder cambiarse por IA real después (posible producto Hive).
- Contrato: `IZ.assistant.ask(text, ctx) → Promise<{ ok, text (con **negrita**), table{columns,rows,onRow}, tableTitle, chart{type: bar|hbar|line, cfg}, note, sql:[{sql,params}], link{view,label}, actions:[{label,icon,run}], suggest:[...], ctx }>`. `IZ.assistant.setEngine({name, ask})` para enchufar otro motor (p. ej. Claude detrás de Firebase Functions, nunca con la clave en el navegador).
- `js/assistant/engine.js`: normaliza (minúsculas, sin acentos), extrae período (hoy, ayer, semanas, meses, trimestres, años, «últimos N…», nombres de mes ± año, Navidad, histórico; recorta a los datos), canal, y entidades (SKU, proveedor por palabra distintiva, empleado por nombre salvo si dice «cliente», categoría con sinónimos, productos por coincidencia de todas las palabras; prioriza nombres donde la palabra no va tras preposición: «aceite de oliva» ≠ «jabón de aceite»). Puntuación: solo cuentan intents con alguna palabra clave; entidades desempatan; sin palabra clave → valor por defecto según entidad (producto→stock, proveedor→ficha, empleado→ficha, categoría→ventas). Seguimiento: si solo hay período/canal/entidad, reutiliza el último intent (`ctx`).
- `js/assistant/intents.js`: 38 intents (stock, ventas, rankings, día/hora, ticket, margen, pagos, canal, clientes, proveedores, pedidos, compras, campañas, inversión, tráfico, dependientes, empleado, ausencias, coste personal, EBITDA, gastos, IVA, qué hacer hoy, ayuda). Toda consulta pasa por `A.Q/A.Q1/A.V` para mostrar el SQL exacto. Acciones = abrir formularios existentes (`IZ.openPOForm` con cantidades, `IZ.openAdjust`, fichas); nunca escriben solas.
- `js/assistant/phrases.js`: textos ES/EN (`aq_*` preguntas de ejemplo, `ap_*` períodos, `a_*` respuestas). `IZ.sqlOpen(sql)` en sqlconsole.js abre la consola con la consulta.
- Conversación en memoria + preguntas en `sessionStorage` (`izadi_ask`); al recargar o cambiar de idioma se vuelven a preguntar con los datos actuales.
- Pruebas: `ask.mjs` (142 frases ES/EN con `ask-cases.json`), `ask-audit.mjs` (14 cifras contra SQL independiente + las 243 consultas mostradas se ejecutan), `ask-ui.mjs` (chips, seguimiento, botones sin escribir datos, SQL, recarga, idioma, móvil). Para añadir una pregunta: intent en intents.js + textos en phrases.js + caso en ask-cases.json.

## Datos generados (semilla fija, as_of 2026-12-15)
324 productos · 40 proveedores · ~12.450 clientes · 17 empleados (15 activos) · ~160.000 ventas · ~467.000 líneas · ~4.900 pedidos de compra · 130 campañas · 532 gastos · 5.400 filas de tráfico. ~61 MB. Generación ~4 s en Node, ~6 s en navegador.
Cifras de control: ventas netas 2025 ≈ 1,54 M€ (últimos 12 meses ≈ 1,84 M€); margen bruto ≈ 44 %; últimos 12 meses EBITDA ≈ 130 k€ (7,1 %); compras ≈ 108 % del coste de ventas (mermas y reposición).
IVA: 4 % básicos, 10 % resto alimentación, 21 % alcohol y cosmética. SS empresa 31,9 %. Festivos nacionales + Euskadi (Semana Santa calculada). Tienda cerrada domingos y festivos.
Ticket medio en KPIs = con IVA (`total / tickets`); en Empleados se muestra sin IVA y está rotulado.

## Estructura
```
index.html  css/app.css  js/{core,i18n,catalog,seed,db,ui,charts,app}.js  js/views/*.js  js/assistant/{engine,intents,phrases}.js
js/vendor/  (sql.js, ECharts + licencias)   assets/ (hive-mark.svg = logo plataforma y favicon; logo-mark.svg = hoja de Izadi; fuentes Nunito OFL)
media/      (portada-1080.mp4, portada-720.mp4, poster.jpg)
tools/video/ (anim.html colmena Hive + rec.mjs: canvas → Playwright → ffmpeg, bucle 8 s 30 fps; anim-izadi-hojas.html = versión anterior de hojas, sin uso)
tools/test/  (gen-node.mjs, smoke.mjs, flows.mjs, cover.mjs, ask.mjs + ask-cases.json, ask-audit.mjs, ask-ui.mjs)
marca/miniatura/ (thumb.html, shot.jpg, miniatura-hive-gestion.png 2400×1254 para LinkedIn)
docs/capturas/ (capturas del README)
```

## Probar
`python3 -m http.server 8080` en la raíz. `?portada=0` salta la portada; `?lang=en`.
Pruebas (Playwright global): `export NODE_PATH=$(npm root -g)` y luego `node tools/test/gen-node.mjs`, `smoke.mjs`, `flows.mjs`, `cover.mjs` (con el servidor levantado). Regenerar video: `node tools/video/rec.mjs`.

## Estado
- 2026-12-18 v1.2.0: pestaña «Pregúntale a tu tienda» (asistente sin IA). Entrega en `/mnt/project-files/hive-gestion/` (hive-gestion.zip v1.2 = fuente actual). Pendiente: subirlo, revisarlo; más adelante, motor con IA real vía servidor si Rama lo pide.
- 2026-12-15 v1.1.0: plataforma renombrada a Hive Gestión con selector de negocio. Entrega en `/mnt/project-files/hive-gestion/` (hive-gestion.zip = fuente actual, guia-github.md, miniatura, CLAUDE.md). La entrega anterior `/mnt/project-files/izadi/` queda obsoleta. Pendiente: que Rama cree el repo, haga push, active Pages y lo revise; sumarlo al portfolio personal.

## Changelog
- 1.2.0 (2026-12-18): «Pregúntale a tu tienda»: chat sobre los datos del local, 38 tipos de pregunta ES/EN, fechas, canal, productos/proveedores/personas, seguimiento, SQL visible, botones que abren formularios; pruebas ask/ask-audit/ask-ui.
- 1.1.0 (2026-12-15): la plataforma pasa a llamarse Hive Gestión (marca Hive); Izadi queda como la tienda. Nueva portada con video de colmena, pantalla «Elige tu negocio», selector de tienda en la barra lateral, README/miniatura/guía con el nombre nuevo.
- 1.0.0 (2026-12-15): primera versión completa. Portada con video propio, 10 secciones, stock/compras/ventas editables, consola SQL con 10 ejemplos, recomendaciones, ES/EN, móvil, README con capturas y miniatura.
