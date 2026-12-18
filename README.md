# Hive Gestión · Plataforma de gestión para pymes

**Demo en vivo:** https://rbelmes.github.io/hive-gestion/

**Hive Gestión** es una plataforma de gestión pensada para el dueño o gerente de una pyme. El dueño entra en Hive, elige su negocio (puede tener más de uno) y trabaja con los datos de esa tienda. La demo abre **Izadi**, una tienda gourmet de productos naturales y ecológicos en Bilbao, con tienda física y venta online y unos 15 empleados. *Izadi* significa «naturaleza» en euskera.

Hive es también el nombre de mi demo de RRHH ([hiveportfolio](https://github.com/rbelmes/hiveportfolio)): las dos comparten marca.

> Proyecto de portfolio. Las empresas, los productos, los proveedores, los clientes y los empleados son **100 % ficticios** y se generan por código.

![Portada](docs/capturas/portada.jpg)

![Elegir negocio](docs/capturas/elegir-negocio.jpg)

## Qué incluye (dentro de Izadi)

| Sección | Qué responde |
|---|---|
| **Inicio** | ¿Cómo va el negocio hoy? Ventas, margen, tickets, stock y los avisos más urgentes. |
| **Ventas** | Evolución por canal, categorías con margen, mapa de calor día × hora, medios de pago, ranking de productos y registro de ventas nuevas. |
| **Stock** | Inventario editable: alta y edición de productos, ajustes (recuento, merma, devolución), clasificación ABC, cobertura en días y estado de cada producto. |
| **Proveedores y compras** | Puntualidad y plazos por proveedor, pedidos de compra (crear, recibir, cancelar). Al recibir un pedido sube el stock. |
| **Clientes** | Segmentación RFM (campeones, fieles, en riesgo, perdidos…), nuevos vs. recurrentes y ficha de cada cliente. |
| **Marketing** | Inversión vs. ingresos, ROAS por canal y campaña, tráfico web por fuente. |
| **Empleados** | Plantilla, coste laboral, ventas por dependiente, carga de trabajo por hora y próximas ausencias. |
| **Finanzas** | Cuenta de resultados, EBITDA, punto de equilibrio, gastos por categoría y estimación trimestral de IVA (modelo 303). |
| **Recomendaciones** | 13 reglas automáticas con acción directa (pedir a un proveedor, revisar una campaña…) y un semáforo de 8 indicadores. |
| **Pregúntale a tu tienda** | Un asistente de chat: preguntas con tus palabras («¿cuánto aceite me queda?», «ventas online de noviembre», «¿y el año pasado?») y responde con el dato, una tabla o un gráfico, la consulta SQL que usó y botones que abren el formulario que toca (pedir al proveedor, ajustar stock…). |
| **Consulta SQL** | Consola SQL sobre toda la base: 10 consultas de ejemplo (cohortes, funciones de ventana, productos que se compran juntos…), explorador del esquema y exportación a CSV. |

Todo funciona en **español e inglés** (selector en la portada y en la barra superior) y se adapta al móvil.

## La base de datos

Al abrir la demo por primera vez se genera en tu navegador una base **SQLite** con 3 años de actividad:

- unas 160.000 ventas y 470.000 líneas de venta
- 324 productos, 40 proveedores, unos 12.500 clientes y 17 empleados
- unos 4.900 pedidos de compra, 130 campañas, gastos y tráfico web

La generación usa una semilla fija, así que los datos son siempre coherentes: estacionalidad, Navidad, festivos de Euskadi, IVA español (4 %, 10 % y 21 %), Seguridad Social a cargo de la empresa y plazos reales de cada proveedor. La base se guarda en tu navegador (IndexedDB). Las ventas, pedidos y ajustes que hagas se conservan al recargar. El botón **Restablecer datos** vuelve al estado inicial.

## Capturas

| | |
|---|---|
| ![Inicio](docs/capturas/home.jpg) | ![Ventas](docs/capturas/sales.jpg) |
| ![Stock](docs/capturas/stock.jpg) | ![Proveedores](docs/capturas/suppliers.jpg) |
| ![Clientes](docs/capturas/customers.jpg) | ![Marketing](docs/capturas/marketing.jpg) |
| ![Finanzas](docs/capturas/finance.jpg) | ![Recomendaciones](docs/capturas/insights.jpg) |
| ![Pregúntale a tu tienda](docs/capturas/preguntale.jpg) | ![Consulta SQL](docs/capturas/sql.jpg) |

## Pregúntale a tu tienda

Entiende 38 tipos de pregunta sobre stock, ventas, productos, clientes, proveedores y pedidos, marketing, equipo y finanzas, en español y en inglés. Reconoce productos, categorías, proveedores, personas, fechas («ayer», «el mes pasado», «marzo de 2025», «los últimos 3 meses», «Navidad») y canal (tienda física u online), y recuerda el tema para preguntas de seguimiento.

Esta versión **no usa IA**: es un motor de reglas que convierte la pregunta en consultas SQL de solo lectura sobre la base del navegador. No necesita servidor ni claves. El motor está separado de la pantalla (`IZ.assistant.setEngine`), así que más adelante se puede cambiar por un modelo de lenguaje detrás de un servidor sin rehacer la interfaz. El asistente nunca cambia datos por su cuenta: sus botones abren los formularios de siempre.

## Tecnología

- HTML, CSS y JavaScript sin frameworks ni paso de compilación.
- [sql.js](https://github.com/sql-js/sql.js) 1.17 (SQLite compilado a WebAssembly) para la base de datos en el navegador.
- [Apache ECharts](https://echarts.apache.org/) 5.6 para los gráficos.
- Fuente Nunito (licencia OFL). Todas las librerías van incluidas en el repo: no depende de ningún CDN.
- Sin servidor ni claves: se publica tal cual en GitHub Pages.

## Probarlo en local

```bash
python3 -m http.server 8080
# abrir http://localhost:8080
```

Añade `?portada=0` a la URL para saltar la portada y `?lang=en` para abrirla en inglés.

## Pruebas

Con Playwright instalado (`npm i -g playwright`):

```bash
export NODE_PATH=$(npm root -g)
node tools/test/gen-node.mjs   # genera la base en Node y muestra cifras de control
node tools/test/smoke.mjs      # abre todas las secciones en ES y EN, busca errores y traducciones que falten
node tools/test/flows.mjs      # registra una venta, ajusta stock, crea un producto, crea y recibe un pedido, prueba la consola SQL
node tools/test/cover.mjs      # portada, elegir negocio y volver con «Cambiar»
node tools/test/ask.mjs        # 142 formas de preguntar (ES y EN) y el tipo de respuesta esperado
node tools/test/ask-audit.mjs  # cifras del asistente contra SQL escrito aparte y que todo el SQL mostrado se ejecute
node tools/test/ask-ui.mjs     # chat: sugerencias, seguimiento, botones, SQL, recarga, idioma y móvil
```

## Portfolio

Más proyectos en [rbelmes.github.io](https://rbelmes.github.io).
