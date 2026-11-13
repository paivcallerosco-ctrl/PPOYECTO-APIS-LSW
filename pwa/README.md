# Screener de opciones (PWA en React + TypeScript)

Pantalla única del screener del equipo Balines: recomendaciones **reales** del backend en sus 3 modos
(Libre, Por estrategia, Por empresa) para las 4 estrategias (PMCC, The Wheel, Ratio/Backspread y Gamma Scalping),
con inicio de sesión y el flujo **elegir → revisar → guardar en BORRADOR → confirmar → ejecutar en Alpaca paper**.
Abajo queda el análisis visual (velas, 12 cores, desglose del puntaje y panel operativo) con datos de demostración,
hasta que existan los endpoints de `QUE-DEBE-LLEVAR.md`.

## Cómo correrlo (2 terminales)

Requisitos: Node 20 o más nuevo y el `.env` del backend con `JWT_SECRET` (ver `.env.example` de la raíz).

Terminal 1, en la raíz del proyecto (el backend):

```bash
npm install
npm run dev
```

Terminal 2, también en la raíz (la primera vez instala las dependencias de la PWA):

```bash
npm run pwa:instalar
npm run pwa
```

Abre http://localhost:5173. Vite manda todo lo que empieza con `/api` al backend en `http://localhost:3020`,
así que no hay que configurar CORS en desarrollo.

## Uso

1. **Recomendaciones reales**: elige el modo. En "Por empresa" escribe el ticker y presiona Buscar.
2. Haz clic en una fila: se abre el panel con el contrato, la probabilidad (Monte Carlo, si la estrategia la da)
   y el `body_para_guardar` exacto que se manda.
3. **Iniciar sesión** (arriba a la derecha de la sección) con un usuario de la tabla `usuarios`. Ver la lista no lo pide;
   guardar y ejecutar sí (`Authorization: Bearer <token>`). El token vive solo en esa pestaña.
4. Marca "Revisé strikes, vencimientos y primas" → **1. Guardar en BORRADOR** (todavía no hay orden).
5. **2. Iniciar operación (Alpaca paper)** pide confirmación y llama a `POST /estrategias/<e>/:id/ejecutar`.
   Las órdenes de opciones solo se llenan de 9:30 a 16:00 hora de Nueva York.
   Gamma Scalping no tiene `/ejecutar` en el backend: queda guardada y se ajusta con `/:id/ajustar`.
6. "Eliminar borrador" borra la posición guardada si te arrepentiste antes de ejecutarla.

## Endpoints que usa

| Pantalla | Endpoint |
|---|---|
| Lista en 3 modos | `GET /recomendaciones`, `?estrategia=`, `?ticker=` |
| Iniciar sesión | `POST /auth` |
| Guardar | `POST /estrategias/pmcc`, `/wheel`, `/ratio-spread`, `/gamma-scalping` |
| Ejecutar | `POST /estrategias/<e>/:id/ejecutar` (PMCC, Wheel, Ratio) |
| Eliminar borrador | `DELETE /estrategias/<e>/:id` |

## Variables (opcional, archivo `pwa/.env`)

- `VITE_API_URL`: URL de la API. Vacío = `/api/v1` (pasa por el proxy de Vite).
- `VITE_USAR_API=false`: esconde la sección real y deja solo la demo.
- `VITE_PROXY_API`: a dónde manda Vite el `/api` (por defecto `http://localhost:3020`).

## Otros comandos (dentro de `pwa/`)

```bash
npm run build        # PWA en dist/
npm run build:html   # un solo archivo en dist-html/index.html
npm run typecheck
```

Stack: Vite 5, React 18, TypeScript 5.6. Solo `fetch` nativo y variables CSS; la gráfica es SVG propio.

## Estructura

```
src/
  pages/StrategyScreenerPage.tsx   página y estado
  components/
    ApiRecomendaciones.tsx         recomendaciones REALES, sesión, guardar / ejecutar / eliminar
    CandleChart.tsx                velas + capas (demo)
    CoresPanel.tsx, StrategyList.tsx, ScoreBreakdown.tsx, OperationPanel.tsx (demo)
    QuoteHeader.tsx, TopBar.tsx, EventTables.tsx
  lib/            quant (r = 5 %, igual que el backend), estrategias, cores, indicadores, datos demo
  services/screenerApi.ts          llamadas al backend con token y reintentos
```
