# API REST de estrategias con opciones financieras (Equipo 2 – Balines, IT Tepic)

API REST + PWA para analizar, valuar y ejecutar (en paper trading) estrategias con opciones.
Módulos: **F0** motor cuantitativo (Black-Scholes, binomial CRR, griegas, IV por Newton-Raphson) y
**F5** estrategias (The Wheel, PMCC/LEAPS, Ratio Spread/Backspread, Gamma Scalping).
Responde y comenta en español.

## Stack y comandos
- Node + Express 5, código ES (`import`/`export`) transpilado con Babel (`src/.babelrc`).
- MongoDB Atlas con Mongoose 9 · Supabase (PostgreSQL) · errores con `@hapi/boom`.
- `npm run dev` → nodemon + babel-node, servidor en `http://localhost:3020/api/v2` (la v1 en `/api/v1` es de adorno: solo health y auth).
- `npm run test:motor` → pruebas del motor multi-pierna (cuando exista). Córrelo antes de cada commit.
- Pruebas manuales de endpoints: archivos `request/*.http`.

## Estructura
- `src/api/v2/routes` → `controllers` → `services` → `models` (Mongo) o Supabase.
- `src/api/v2/quant/`: matemáticas puras, sin Express ni base de datos (`valuar.js`, `iv.js`, `multipierna.js`).
- `src/config/`: `config.js` (variables de entorno), `database.config.js` (Mongo), `supabase.config.js`.
- `src/middlewares/resp.handler.js`: formato de respuesta `{ message, data, success, fail }`.

## Estado actual de la API (revisado el 2026-10-17)
- Implementado: `GET`, `GET /:id` y `POST` de `/posiciones` (The Wheel), `/cadenas-opciones`, `/estrategias`,
  `/usuarios` y `/resultados-valuacion` (sin `PUT`/`DELETE`, sin autenticación); `POST /quant/valuar` y `POST /quant/iv`.
- NO implementado todavía (no asumas que existe): `/auth`, `/underlyings`, `/legs`, `/metrics`,
  `/payoff-matrix`, `/recommend-option-symbol`, `/protective-put`, `/collar-spread`, `/account`, `/orders`,
  `/etiquetas`, `/analisis/preseleccion`, `/health`, `/sp/json`, middleware `x-mode` y conexión con brokers.
  Son las APIs generales [G]; cada una tiene su fase en `docs/plan-desarrollo.md`.
- De The Wheel (las hace su responsable): `/posiciones`, `/estrategias/:id/resumen` y `estrategia_id` en `Posicion.js`.
- Ratio Spread / Backspread (Ivan): rutas bajo `/estrategias/ratio-spread` según `docs/plan-desarrollo.md`.

## Convenciones de código (obligatorias)
- Responder siempre con `OK(mensaje, data)` o lanzar errores de boom; el manejador de `app.js` los convierte en `FAIL`.
- Boom correcto: `badRequest` 400, `notFound` 404, `conflict` 409, `serverUnavailable` 503, `badGateway` 502.
  `serviceUnavailable` NO existe en @hapi/boom.
- Los `RangeError` del motor se convierten en `boom.badRequest` dentro de los services; cualquier otro error se relanza.
- Supabase solo a través de `getSupabase()` de `config/supabase.config.js`; nunca `createClient` en un service.
- Imports con extensión `.js` y mayúsculas exactas (Linux distingue `Iv.js` de `iv.js`).
- Filtros de query: `String(query.x).trim().toUpperCase()`.
- Validar ObjectId con `mongoose.isValidObjectId` antes de consultar.
- Nombres de variables, campos y mensajes en español, igual que el resto del proyecto.
- `routes/index.js` es compartido: las rutas `/estrategias/<estrategia>` se registran ANTES de `/estrategias`
  (si no, Express toma el nombre de la estrategia como `:id`).
- No modificar archivos de otras estrategias sin avisar (ej. `Posicion.js` es de The Wheel).

## Seguridad
- Nunca leer, mostrar, copiar ni commitear `.env`. Toda variable nueva va también en `.env.example` con valor de ejemplo.
- Llaves de brokers (Alpaca, Webull) solo en el servidor; nunca en la PWA ni en el repositorio.
- No mostrar detalles internos en respuestas 500; registrarlos en consola.

## Dominio financiero: reglas que el código debe respetar
- 1 contrato = 100 acciones. Precios y P/L por acción; totales por contrato = ×100.
- `T` en años; `r`, `q` y volatilidad en decimal (0.05 = 5%).
- Griegas: theta por día, vega y rho por 1% de cambio.
- Binomial: la probabilidad `p` debe estar en [0,1]; si no, `RangeError`.
- Pierna: `{ accion: 'COMPRA'|'VENTA', tipo: 'CALL'|'PUT', strike, cantidad, prima, fecha_vencimiento }`;
  signo +1 compra, −1 venta. Cada pata tiene su propio vencimiento (el PMCC usa vencimientos distintos).
- Con vencimientos distintos, el P/L "al vencimiento" se mide al vencimiento más cercano: la pata corta vale su
  intrínseco y las demás se valúan con Black-Scholes con el tiempo que les resta.
- P/L al vencimiento = Σ signo · cantidad · (valor intrínseco − prima).
- Crédito neto = primas vendidas − primas compradas (positivo = crédito).
- Pendiente final = Σ signo · cantidad de las patas CALL: > 0 ganancia ilimitada, < 0 pérdida ilimitada.
  Los puts no son ilimitados: el precio no baja de 0.

### Reglas de las 4 estrategias (F5)
- **Ratio Spread / Backspread**: ratio spread = COMPRA 1 en K1 y VENTA N en K2; backspread = VENTA 1 en K1 y
  COMPRA N en K2. Calls: K1 < K2. Puts: K1 > K2. Ratio por defecto 1:2; cantidades enteras y distintas.
- **The Wheel**: put en efectivo fuera del dinero (Δ ≈ 0.30, colateral K × 100) → si lo asignan, 100 acciones por
  contrato → calls cubiertas con K_call ≥ costo base → si asignan la call, se venden las acciones y se repite.
  Costo base = K_put − Σ primas del ciclo. Breakeven del put = K − prima.
- **PMCC / LEAPS**: COMPRA call LEAPS en el dinero (Δ ≥ 0.80, más de un año) + VENTA de calls cortas fuera del dinero
  de vencimiento corto. Regla: K_corta − K_LEAPS > débito neto, y la corta vence antes que la LEAPS.
- **Gamma Scalping**: opciones compradas (largo gamma) + acciones para quedar delta-neutral:
  acciones = −(Δ neta por acción × 100 × contratos), en enteros. Se rebalancea al salir de un umbral de delta.
  Gana si la volatilidad realizada supera a la implícita pagada (el costo es theta).
- El detalle de fórmulas, riesgos y casos de referencia de cada estrategia está en `.claude/agents/experto-finanzas.md`.

### Casos de referencia de Ratio Spread / Backspread (S=100, T=0.25, r=0.05, σ=0.30; tolerancia 0.01)
| Caso | Crédito neto | Breakevens | Ganancia máx. | Pérdida máx. | Δ / Γ / Vega / Θ netas |
|---|---|---|---|---|---|
| Call backspread V1C100 C2C110 | +0.89 | 100.89, 119.11 | ilimitada | −9.11 en 110 | 0.070 / 0.0212 / 0.159 / −0.027 |
| Call ratio C1C100 V2C110 | −0.89 | 100.89, 119.11 | +9.11 en 110 | ilimitada | −0.070 / −0.0212 / −0.159 / 0.027 |
| Put backspread V1P100 C2P90 | +1.86 | 81.86, 98.14 | +81.86 (S=0) | −8.14 en 90 | 0.048 / 0.0105 / 0.078 / −0.014 |

## Brokers
- Alpaca (paper): órdenes multi-leg con `order_class: "mleg"`, `ratio_qty` simplificado (1:2, no 2:4).
  Rechaza patas vendidas descubiertas: el backspread pasa, el ratio spread probablemente no.
- Las órdenes de opciones solo se llenan de 9:30 a 16:00 hora de Nueva York.
- Toda llamada a un broker pasa por `services/brokers/index.js`; las estrategias no llaman a Alpaca o Webull directo.

## Plan de desarrollo (Ratio Spread / Backspread + APIs generales)
El detalle de cada fase (archivos, endpoints, modelo, validaciones y criterio de terminado) está en
`docs/plan-desarrollo.md`. Léelo antes de trabajar en una fase. El avance real se registra en `docs/reportes/`.
| Fase | Estrategia | APIs generales [G] |
|---|---|---|
| 0 | Preparación: Git, credenciales, llaves de Alpaca, sandbox de Webull | `/health` |
| 1 | `quant/multipierna.js` + `npm run test:motor` | — |
| 2 | `POST /estrategias/ratio-spread/analizar` | `/metrics`, `/payoff-matrix` |
| 3 | Modelo `ratio_spreads`, CRUD, piernas, `validarReferencias()` | `/legs`, PUT/DELETE de los CRUD, `/quant/valuar` → `/resultados-valuacion` |
| 4 | Adaptador de Alpaca, `utils/occ.js`, `/cadena/:ticker` | `/account`, `/orders`, `/underlyings`, `/etiquetas` |
| 5 | `POST /sugerir` | `/recommend-option-symbol`, `/analisis/preseleccion` |
| 6 | `/ejecutar` y `/seguimiento` en paper | `/protective-put`, `/collar-spread` (si se confirman) |
| 7 | Adaptador de Webull | `/auth` (`x-database`, `x-broker`), middleware `x-mode` |
| 8 | Swagger, `.http` completo, README | `/sp/json`, `/sp/v1` |

## Flujo con agentes (`.claude/agents/`)
1. `desarrollador-backend` implementa la fase o el cambio, lo prueba y da un resumen en el chat.
   Cuando Ivan escribe "realiza tu reporte completo", la conversación principal llama a `desarrollador-backend`
   pasándole los resúmenes de todo lo hecho en la sesión, y el agente genera o amplía
   `docs/reportes/sesion-AAAA-MM-DD.md` con un bloque por trabajo (formato fijo definido en el agente).
2. `experto-finanzas` revisa los bloques que tocan lógica financiera y anota su veredicto en
   "Revisión del otro agente" de ese bloque.
3. Si hay errores (`FIN-NNN`), `desarrollador-backend` los corrige. Se repite hasta que el veredicto sea "Correcto".
4. El usuario revisa el resultado y hace el commit (los agentes no hacen commit).

## Forma de trabajo
- Seguir el plan de desarrollo por fases (Fase 0 a 8). Una fase a la vez, con su prueba y su commit.
- Antes de cambiar algo, explicar qué y por qué; esperar confirmación en cambios grandes.
- Ante una duda que no se resuelva con el proyecto (reportes, este archivo, código, `package.json`), no adivinar:
  preguntarle a Ivan con preguntas concretas y numeradas, indicando la opción recomendada.
- Después de cambiar código: `npm run dev` sin errores, `npm run test:motor` en verde y probar el `.http` afectado.
