# Spec: Interfaz del screener (PWA, carpeta pwa/)

## Purpose
Pantalla del equipo para ver recomendaciones reales, analizarlas en la gráfica y operar en Alpaca paper con confirmación.
Stack: Vite 5 + React 18 + TypeScript. Habla con el backend por `/api/v1` (proxy de Vite en desarrollo).

## Requirements

### Requirement: Velas reales
La gráfica SHALL usar las velas de `GET /mercado/barras?ticker=&dias=220` y las noticias de `GET /noticias?ticker=&horas=168`.
Si la API falla o hay menos de 60 velas, SHALL usar los datos de demostración y decir por qué (etiqueta DEMO con el motivo).
Lo que todavía no tiene endpoint (institucional, calendario, fundamentales) SHALL marcarse como demo.

#### Scenario: Ticker cualquiera
- **WHEN** se busca un ticker válido que no está en la lista de sugerencias (ej. PLTR)
- **THEN** la gráfica sale con sus velas reales y la etiqueta "Velas reales".

### Requirement: Operar con confirmación
Guardar SHALL pedir sesión (`POST /auth`) y que la persona marque "Revisé". Ejecutar SHALL pedir confirmación del navegador.
Guardar y ejecutar NO SHALL reintentarse solos (no se duplican órdenes). Los botones de la demo SHALL decir "Simular" y no mandar nada.

### Requirement: Posiciones y Órdenes
`#/posiciones` SHALL listar las posiciones de Wheel, PMCC, Ratio, Gamma y Coberturas con Seguimiento (si tienen orden), Ejecutar y
Eliminar (si están en BORRADOR, con confirmación). `#/ordenes` SHALL listar las órdenes del broker (abiertas, cerradas o todas) y
permitir cancelar una abierta con confirmación.

### Requirement: Instalable
El build de producción SHALL incluir `manifest.webmanifest`, íconos 192/512 (y maskable) y un service worker que guarda solo la
"cáscara" de la app; las rutas `/api` NUNCA SHALL guardarse en caché.

### Requirement: Endpoint de velas
`GET /mercado/barras` SHALL regresar `{ ticker, broker, temporalidad, total, ultima_barra, barras: [{ t, o, h, l, c, v }] }` de la más vieja
a la más nueva; sin ticker, ticker inválido o `dias` fuera de 20–500 → 400; sin barras → 404; broker sin llaves → 503. Es libre (GET).
