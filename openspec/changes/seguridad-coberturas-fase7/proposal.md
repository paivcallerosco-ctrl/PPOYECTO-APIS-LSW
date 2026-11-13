# Proposal

## Why

Al revisar el proyecto completo aparecieron riesgos con dinero real de por medio (aunque sea paper):
- `POST /protective-put` y `/collar-spread` mandaban una orden a MERCADO a Alpaca en cuanto se llamaban, sin guardar nada, sin protección
  contra órdenes dobles y aceptando cantidades que no son múltiplo de 100 (150 acciones = 1.5 contratos, que Alpaca rechaza).
- `ejecutar` de PMCC y de Ratio (y el rol del PMCC) mandaban dos órdenes si llegaban dos peticiones al mismo tiempo (comprobado: 2 órdenes).
- Ninguna ruta pedía sesión, aunque `openspec/config.yaml` exige autenticación en las rutas que ejecutan órdenes.
- Faltaba la Fase 7 del plan: `/auth`, `x-mode`, `x-broker` y el adaptador de Webull.

## What Changes

- Nuevo `services/ordenSegura.service.js` (candado atómico + `client_order_id` + traducción de errores) usado por Wheel, PMCC, Ratio y Coberturas.
- Coberturas rehechas: analizar → BORRADOR → ejecutar (orden límite) → seguimiento, con su modelo `coberturas`.
- `POST /auth` (JWT con usuarios de Supabase o MongoDB) y protección de POST/PUT/DELETE salvo las rutas de cálculo.
- Cabeceras `x-broker`, `x-mode` y `x-database` con AsyncLocalStorage; adaptador de Webull con la misma interfaz (503/501 hasta tener sandbox).
- Arreglos del Wheel: costo base de las ACCIONES con put rolado (313.85, antes 316), `primas_totales` redondeado, RECOMPRADA en Swagger.
- Se quita la ruta obsoleta `GET /estrategias/ratio-spread/cadena/:ticker` (la reemplaza `/cadenas-opciones/:ticker/vivo`).

## Capabilities

### New Capabilities

- `coberturas`, `autenticacion`, `ejecucion-ordenes`, `motor-f0` y `recomendaciones` (estas dos documentan lo que ya existía).

### Modified Capabilities

- `the-wheel`, `pmcc` y `ratio-spread`: usan el envío sin duplicar y sus rutas de escritura piden token.

## Impact

- Nueva dependencia: `jsonwebtoken`. Nuevas variables: `JWT_SECRET`, `JWT_EXPIRA`, `WEBULL_APP_KEY`, `WEBULL_APP_SECRET`.
- Los `.http` que guardan o mandan órdenes llevan `Authorization: Bearer {{token}}` (token de `request/auth.http`).
- GitHub Actions levanta una MongoDB con réplica y corre también Pact (PMCC, Wheel, Ratio, Gamma) y las pruebas de integración.
