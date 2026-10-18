# Plan de desarrollo – Ratio Spread / Backspread + APIs generales

Responsable: Ivan · Equipo 2 – Balines · Versión 2 del 2026-10-17
El avance real de cada fase se registra en `docs/reportes/` (no en este archivo).
Las APIs generales del proyecto van marcadas con **[G]**. Si el equipo reparte alguna [G] a otro compañero,
se marca aquí como "(asignada a: nombre)" y no se implementa en este plan.

## Índice
**Fase 0 – Preparación**
- 0.1 Repositorio Git y primer commit (sin `.env`)
- 0.2 Verificar `npm run dev` y los `.http` existentes
- 0.3 Rotar credenciales de MongoDB Atlas y Supabase
- 0.4 Cuenta de paper trading en Alpaca y llaves en el `.env`
- 0.5 Solicitar el sandbox de Webull
- 0.6 [G] `GET /health`

**Fase 1 – Motor multi-pierna**
- 1.1 `quant/multipierna.js`
- 1.2 Vencimientos distintos por pata
- 1.3 `scripts/probar-multipierna.js` y `npm run test:motor`
- 1.4 Validación contra los casos de referencia

**Fase 2 – Análisis de la estrategia**
- 2.1 `services/ratioSpread.service.js`
- 2.2 `POST /estrategias/ratio-spread/analizar`
- 2.3 Registro de la ruta en `routes/index.js`
- 2.4 [G] `GET /metrics`
- 2.5 [G] `GET /payoff-matrix`
- 2.6 `request/ratioSpread.http`

**Fase 3 – Guardar posiciones y CRUD**
- 3.1 Modelo `ratio_spreads`
- 3.2 CRUD de posiciones
- 3.3 CRUD del subdocumento `piernas`
- 3.4 `validarReferencias()`
- 3.5 [G] `/legs`
- 3.6 [G] `PUT` y `DELETE` de `/cadenas-opciones`
- 3.7 [G] `PUT` y `DELETE` de `/estrategias`
- 3.8 [G] `PUT` y `DELETE` de `/usuarios`
- 3.9 [G] `PUT` y `DELETE` de `/resultados-valuacion`
- 3.10 [G] Conectar `/quant/valuar` con `/resultados-valuacion`

**Fase 4 – Conexión con Alpaca**
- 4.1 Adaptador de Alpaca e interfaz común de brokers
- 4.2 `utils/occ.js`
- 4.3 `GET /estrategias/ratio-spread/cadena/:ticker`
- 4.4 [G] `GET /account`
- 4.5 [G] `GET /orders`
- 4.6 [G] `/underlyings`
- 4.7 [G] `/etiquetas`

**Fase 5 – Sugerencia de strikes**
- 5.1 `POST /estrategias/ratio-spread/sugerir`
- 5.2 [G] `POST /recommend-option-symbol`
- 5.3 [G] `GET /analisis/preseleccion`

**Fase 6 – Ejecución en paper trading**
- 6.1 `POST /estrategias/ratio-spread/:id/ejecutar`
- 6.2 `GET /estrategias/ratio-spread/:id/seguimiento`
- 6.3 Decisión sobre el ratio spread en Alpaca
- 6.4 [G] `POST /protective-put` (solo si el profesor lo confirma)
- 6.5 [G] `POST /collar-spread` (solo si el profesor lo confirma)

**Fase 7 – Conexión con Webull y acceso**
- 7.1 Adaptador de Webull
- 7.2 [G] `POST /auth` con cabeceras `x-database` y `x-broker`
- 7.3 [G] Middleware `x-mode`

**Fase 8 – Calidad y entrega**
- 8.1 Swagger en `/api-docs`
- 8.2 [G] `GET /sp/json`
- 8.3 [G] `GET /sp/v1`
- 8.4 `.http` completo
- 8.5 README del módulo

Ya implementadas (sin fase): [G] `POST /quant/valuar` · [G] `POST /quant/iv`.
Fuera de este plan (son de The Wheel): `/posiciones`, `/estrategias/:id/resumen`, `estrategia_id` en `Posicion.js`.

## 1. Objetivo y alcance
Agregar al proyecto (Express + Babel, MongoDB y Supabase) un módulo REST que analice, guarde y ejecute en paper
trading las estrategias **Ratio Spread** y **Backspread**, reutilizando el motor F0, e implementar las APIs generales
del proyecto en la fase donde encajan por sus dependencias. Cada fase termina con algo que funciona, se prueba y
queda en su propio commit.

Fuera de alcance: la PWA, las otras estrategias (The Wheel, PMCC, Gamma Scalping) y dinero real.
Entregables: código, `request/*.http`, documentación Swagger y script de pruebas del motor.

## 2. Arquitectura
```
PWA o request/*.http
        ↓
routes  →  controllers  →  services
   ├── quant/multipierna.js  → quant/valuar.js (F0)
   ├── models (MongoDB Atlas)
   ├── services/brokers/index.js → alpaca.adapter.js / webull.adapter.js → APIs de los brokers
   └── config/supabase.config.js → Supabase
```
- `multipierna.js` solo hace matemáticas (sin base de datos ni red); lo usan la estrategia y las [G] de métricas.
- Ninguna ruta llama directo a un broker: siempre por `services/brokers/index.js`.
- Las rutas de estrategias (`/estrategias/<estrategia>`) se registran ANTES de `/estrategias` en `routes/index.js`.

## 3. Fases en detalle

### Fase 0 – Preparación
- 0.1 `git init` y primer commit con las 8 correcciones, comprobando que `.env` no entra.
- 0.2 `npm run dev` y los `.http` de `valuar` e `iv` funcionando.
- 0.3 Rotar credenciales filtradas: nueva contraseña de Atlas y nueva llave de Supabase, repartidas por canal privado;
  revisar con `git log --all -- .env` que el `.env` nunca entró al historial.
- 0.4 Cuenta de paper trading en Alpaca; agregar `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`, `ALPACA_TRADING_URL` y
  `ALPACA_DATA_URL` al `.env` (reales) y al `.env.example` (de ejemplo).
- 0.5 Solicitar el sandbox de Webull.
- 0.6 [G] `GET /api/v1/health`: `{ status, uptime, timestamp, servicios: { mongodb, supabase } }`; MongoDB caído → 503
  con status "degradado"; Supabase sin configurar se informa sin tumbar la respuesta.
- **Terminado cuando:** el servidor arranca con las credenciales nuevas, las viejas ya no sirven, los `.http`
  responden, las llaves de Alpaca están en el `.env` y `/health` responde 200.
- Commit: "Preparación del proyecto y endpoint de salud".

### Fase 1 – Motor multi-pierna
- 1.1 `src/api/v1/quant/multipierna.js`, funciones puras:
  - `validarPiernas`: tipos, strikes > 0, cantidades enteras; `RangeError` con mensaje claro.
  - `valuarPiernas`: prima con `precioBS` si no viene; griegas de cada pata.
  - `pagoVencimiento`: P/L por acción para un precio final.
  - `analizarPosicion`: crédito neto, breakevens, ganancia/pérdida máxima (o ilimitada), griegas netas, totales ×100.
  - `curvaPL`: precios de 60% a 140% de S con P/L al vencimiento y P/L de hoy.
  - `escenarios`: precio −10%, −5%, 0, +5%, +10%; volatilidad +20 y −10 puntos.
- 1.2 Cada pata lleva su propio vencimiento: si son distintos (PMCC), el P/L se mide al vencimiento más cercano y las
  patas vivas se valúan con Black-Scholes con el tiempo restante.
- 1.3 `scripts/probar-multipierna.js` y `npm run test:motor` (imprime ✔/✘ y termina con error si algo falla).
- 1.4 Compara contra los casos de referencia de CLAUDE.md (tolerancia 0.01). Pruebas extra: paridad put-call, ratio 2:3,
  strikes iguales (debe dar error), volatilidad muy baja.
- **Regla desde aquí:** `npm run test:motor` antes de cada commit; si falla, no se avanza.
- **Terminado cuando:** los 3 casos coinciden (< 0.01) y las pruebas extra pasan.
- Commit: "Motor multi-pierna con casos de referencia".

### Fase 2 – Análisis de la estrategia
- 2.1 `ratioSpread.service.js`: traduce variante, tipo, K1, K2 y ratio en patas (reglas de CLAUDE.md), usa primas de
  mercado si vienen o las calcula con el F0, y llama al motor.
- 2.2 `POST /api/v1/estrategias/ratio-spread/analizar` (controlador con `try/catch` + `OK(...)`; `RangeError` → 400).
- 2.3 Registrar la ruta en `routes/index.js` ANTES de `/estrategias`.
- 2.4 [G] `GET /api/v1/metrics`: recibe las patas y el mercado (por query o, si es más claro, se documenta como POST
  equivalente) y devuelve breakeven, pérdida máxima, ganancia máxima y delta neta usando `analizarPosicion`.
- 2.5 [G] `GET /api/v1/payoff-matrix`: devuelve la matriz de P/L (precios × días o precios × volatilidad) usando
  `curvaPL`/`escenarios`, lista para graficar en la PWA.
- 2.6 `request/ratioSpread.http` con los 3 casos de referencia y casos inválidos; casos de `/metrics` y `/payoff-matrix`.
- Nota: el formato de entrada de `/metrics` y `/payoff-matrix` (query vs body) se confirma con Ivan antes de implementarlo.
- **Terminado cuando:** los 3 casos responden por HTTP con los mismos números, `/metrics` coincide con `/analizar`,
  los inválidos dan 400 y `npm run test:motor` pasa.
- Commit: "Análisis de Ratio Spread / Backspread y métricas generales".

### Fase 3 – Guardar posiciones y CRUD
- 3.1 `models/RatioSpread.js` (colección `ratio_spreads`, ver sección 6).
- 3.2 CRUD de posiciones (listar con filtros `ticker`, `variante`, `estado`; consultar; crear con análisis; PUT que
  recalcula; eliminar). Solo una posición en `BORRADOR` se edita o borra; si no → 409.
- 3.3 CRUD del subdocumento `piernas` (cada cambio recalcula el análisis).
- 3.4 `validarReferencias()`: `estrategia_id` (UUID) en `estrategias` de Supabase; `cadena_id` (ObjectId) en
  `cadenas_opciones`; `usuario_id` en `usuarios` cuando haya login. No existe → 400; Supabase sin configurar → 503.
- 3.5 [G] `/api/v1/legs` (GET, POST, PUT, DELETE): CRUD de patas embebidas con recálculo. Antes de implementarlo se
  confirma con Ivan sobre qué documento trabaja (patas de una posición o contratos de una cadena).
- 3.6 [G] `/cadenas-opciones`: `PUT /:id` (con validadores del esquema) y `DELETE /:id`.
- 3.7 [G] `/estrategias`: `PUT /:id` (solo campos permitidos; duplicado → 409) y `DELETE /:id` (referenciada, código
  23503 → 409).
- 3.8 [G] `/usuarios`: `PUT /:id` (si viene password se vuelve a cifrar; nunca se devuelve `password_hash`; email
  duplicado → 409) y `DELETE /:id`.
- 3.9 [G] `/resultados-valuacion`: `PUT /:id` (mismas validaciones que el POST) y `DELETE /:id`.
- 3.10 [G] Al valuar con `/quant/valuar`, guardar también el resumen en `resultados_valuacion` (Supabase) para que la
  PWA lo lea. Cuántas filas (BS y binomial) y qué hacer si Supabase falla se confirma con Ivan.
- En todos los CRUD: id inválido → 400, inexistente → 404, 200 con el registro actualizado o eliminado; casos en los `.http`.
- **Terminado cuando:** todos los CRUD funcionan desde los `.http` con sus errores, las referencias inexistentes dan 400
  y `npm run test:motor` pasa.
- Commit: "CRUD de posiciones, patas y CRUD completos del proyecto".

### Fase 4 – Conexión con Alpaca
- 4.1 `services/brokers/alpaca.adapter.js` y `services/brokers/index.js` con la interfaz común: `obtenerCadena`,
  `enviarOrden`, `consultarOrden`, `obtenerPosiciones`, `cancelarOrden`, `obtenerCuenta`, `listarOrdenes`.
  Sin llaves → 503; error del broker → 502 con el motivo.
- 4.2 `utils/occ.js`: arma y lee símbolos OCC (`AAPL261218C00110000`).
- 4.3 `GET /estrategias/ratio-spread/cadena/:ticker?broker=&vencimiento=&tipo=`.
- 4.4 [G] `GET /api/v1/account`: saldo, poder de compra y estado de la cuenta del broker activo.
- 4.5 [G] `GET /api/v1/orders`: historial de órdenes del broker activo (filtros por estado y fechas).
- 4.6 [G] `/api/v1/underlyings` (GET, POST, PUT, DELETE + carga masiva): catálogo de acciones (ticker, nombre, sector,
  activo) con precio spot del broker. Base de datos (Mongo o Supabase) se confirma con Ivan.
- 4.7 [G] `/api/v1/etiquetas`: catálogo de configuración (brokers activos, motores de BD, puertos) para no dejar
  datos fijos en el `.env`. NUNCA guarda llaves ni contraseñas. Base de datos se confirma con Ivan.
- **Terminado cuando:** se obtiene la cadena real de AAPL y se compara IV y delta de Alpaca contra el F0 en al menos un
  contrato; `/account` y `/orders` responden con la cuenta de práctica; `/underlyings` y `/etiquetas` tienen su CRUD.
- Commit: "Adaptador de Alpaca, cuenta, órdenes y catálogos".

### Fase 5 – Sugerencia de strikes
- 5.1 `POST /estrategias/ratio-spread/sugerir`: con una cadena (Alpaca o Mongo) prueba combinaciones (K1 cerca de Δ 0.50,
  K2 cerca de Δ 0.25–0.30), analiza cada una con precio medio y devuelve las 5 mejores.
- 5.2 [G] `POST /api/v1/recommend-option-symbol`: dado un ticker, tipo (put/call) y criterio (delta objetivo, vencimiento),
  devuelve el símbolo OCC óptimo de la cadena, con su valuación Black-Scholes.
- 5.3 [G] `GET /api/v1/analisis/preseleccion`: Top 5 acciones del S&P 500 para operar. El criterio (volumen,
  volatilidad, tendencia, etc.) y la fuente de datos se confirman con Ivan antes de implementarlo.
- **Terminado cuando:** con cadena real, `/sugerir` y `/recommend-option-symbol` devuelven candidatos coherentes y
  `/analisis/preseleccion` devuelve 5 acciones con el criterio acordado.
- Commit: "Sugerencia de strikes, recomendación y preselección".

### Fase 6 – Ejecución en paper trading
- 6.1 `POST /estrategias/ratio-spread/:id/ejecutar`: orden multi-leg (`order_class: "mleg"`, `ratio_qty` 1 y 2) a la cuenta
  de práctica; guarda el id de la orden; estado `ENVIADA`.
- 6.2 `GET /estrategias/ratio-spread/:id/seguimiento`: si se llenó, guarda precio de ejecución y pasa a `ABIERTA`; P/L real
  contra el previsto; foto en `seguimiento`.
- 6.3 Decidir qué hacer con el ratio spread (Alpaca rechaza patas vendidas descubiertas): órdenes separadas o documentar el rechazo.
- 6.4 [G] `POST /api/v1/protective-put`: compra de un put sobre acciones existentes, con análisis y orden al broker.
- 6.5 [G] `POST /api/v1/collar-spread`: put comprado + call vendida sobre acciones existentes, con análisis y órdenes.
- 6.4 y 6.5 solo se implementan si el profesor las confirma (preguntar a Ivan antes).
- **Terminado cuando:** un backspread se ejecuta en paper en horario de mercado y el seguimiento muestra el llenado.
- Commit: "Ejecución en paper trading y coberturas".

### Fase 7 – Conexión con Webull y acceso
- 7.1 `services/brokers/webull.adapter.js` con la misma interfaz; al menos `obtenerCadena` si el sandbox solo da datos.
- 7.2 [G] `POST /api/v1/auth`: inicio de sesión con usuarios de Supabase (bcrypt) y cabeceras de contexto `x-database`
  y `x-broker` para elegir base de datos y broker por petición. Tipo de token (por ejemplo JWT, que requiere instalar
  `jsonwebtoken`) y rutas protegidas se confirman con Ivan antes de implementarlo.
- 7.3 [G] Middleware `x-mode`: `online` sincroniza con el broker; `offline` solo lee la base local. Se aplica a
  `/underlyings` y a las rutas que consultan brokers.
- **Terminado cuando:** Webull funciona en lo que permita el sandbox (o queda documentado), `/auth` devuelve un token
  válido y las cabeceras `x-database`, `x-broker` y `x-mode` cambian el comportamiento como se acordó.
- Commit: "Adaptador de Webull, autenticación y contexto de petición".

### Fase 8 – Calidad y entrega
- 8.1 Swagger en `/api/v1/api-docs` (`swagger-jsdoc` + `swagger-ui-express`, ya instalados) con comentarios `@openapi`
  en todas las rutas.
- 8.2 [G] `GET /api/v1/sp/json`: contrato OpenAPI en JSON.
- 8.3 [G] `GET /api/v1/sp/v1`: resumen del servicio (nombre y versión de `package.json`, entorno, rutas y estado de `/health`).
- 8.4 `.http` completo: un caso por endpoint y por error.
- 8.5 README del módulo y cómo probarlo. Opcional: pruebas con Jest.
- **Terminado cuando:** la demo corre de punta a punta (cadena real → sugerencia → análisis → guardar → ejecutar →
  seguimiento) y Swagger muestra todas las rutas.
- Commit: "Documentación y pruebas".

## 4. Contrato de la API de la estrategia
Base: `/api/v1/estrategias/ratio-spread`. Respuestas con `{ message, data, success, fail }`.

| Fase | Método | Ruta | Qué hace | Éxito |
|---|---|---|---|---|
| 2 | POST | `/analizar` | Calcula sin guardar | 200 |
| 3 | GET | `/` | Lista (`?ticker=&variante=&estado=`) | 200 |
| 3 | POST | `/` | Crea con su análisis | 201 |
| 3 | GET | `/:id` | Consulta una posición | 200 |
| 3 | PUT | `/:id` | Modifica (BORRADOR) y recalcula | 200 |
| 3 | DELETE | `/:id` | Borra (BORRADOR) | 200 |
| 3 | GET | `/:id/piernas` | Lista las patas | 200 |
| 3 | GET | `/:id/piernas/:piernaId` | Consulta una pata | 200 |
| 3 | POST | `/:id/piernas` | Agrega una pata y recalcula | 201 |
| 3 | PUT | `/:id/piernas/:piernaId` | Modifica una pata y recalcula | 200 |
| 3 | DELETE | `/:id/piernas/:piernaId` | Quita una pata y recalcula | 200 |
| 4 | GET | `/cadena/:ticker` | Cadena real del broker | 200 |
| 5 | POST | `/sugerir` | 5 mejores combinaciones de strikes | 200 |
| 6 | POST | `/:id/ejecutar` | Manda la orden a paper trading | 201 |
| 6 | GET | `/:id/seguimiento` | Estado de la orden y P/L real vs previsto | 200 |

Ejemplo de petición `POST /analizar` (call backspread de referencia):
```json
{
  "ticker": "AAPL",
  "variante": "BACKSPREAD",
  "tipo": "CALL",
  "k1": 100,
  "k2": 110,
  "ratio": { "corto": 1, "largo": 2 },
  "mercado": { "precio_subyacente": 100, "T": 0.25, "tasa_libre_riesgo": 0.05, "volatilidad": 0.30 },
  "primas": null
}
```
- `ratio.corto` = cantidad de la pata K1; `ratio.largo` = cantidad de la pata K2.
- `T` puede cambiarse por `fecha_vencimiento`, igual que en `/quant/valuar`.
- Con `primas: { "k1": 6.60, "k2": 2.80 }` se usan precios de mercado en vez del F0.

Respuesta esperada (resumida): patas con prima y griegas (deltas 0.563 y 0.317), `analisis` con `credito_neto` 0.89,
`breakevens` [100.89, 119.11], `ganancia_ilimitada` true, `max_perdida` −9.11, `griegas_netas`
{ delta 0.070, gamma 0.0212, vega 0.159, theta −0.027 }, `por_contrato` { credito_neto 89.0, max_perdida −910.57 },
además de `curva`, `escenarios` y `avisos`.

## 5. APIs generales [G] y su fase
| API [G] | Fase | Depende de |
|---|---|---|
| `GET /health` | 0 | Nada |
| `GET /metrics`, `GET /payoff-matrix` | 2 | Motor multi-pierna (Fase 1) |
| `/legs` | 3 | Motor multi-pierna |
| `PUT`/`DELETE` de cadenas, estrategias, usuarios y resultados | 3 | Nada |
| Conexión `/quant/valuar` → `/resultados-valuacion` | 3 | Nada |
| `GET /account`, `GET /orders` | 4 | Adaptador de Alpaca |
| `/underlyings`, `/etiquetas` | 4 | Adaptador (precio spot) / configuración |
| `POST /recommend-option-symbol`, `GET /analisis/preseleccion` | 5 | Adaptador + F0 |
| `POST /protective-put`, `POST /collar-spread` | 6 | Adaptador + motor (si se confirman) |
| `POST /auth`, middleware `x-mode` | 7 | Usuarios, ambos brokers |
| `GET /sp/json`, `GET /sp/v1` | 8 | Swagger |

## 6. Modelo de datos (MongoDB, colección `ratio_spreads`)
```js
{
  ticker: 'AAPL',
  variante: 'RATIO' | 'BACKSPREAD',
  tipo_opcion: 'CALL' | 'PUT',
  ratio: { corto: 1, largo: 2 },
  estado: 'BORRADOR' | 'ENVIADA' | 'ABIERTA' | 'CERRADA' | 'EXPIRADA' | 'CANCELADA',
  mercado: { precio_subyacente, T, fecha_vencimiento, tasa_libre_riesgo, volatilidad, dividendos },
  piernas: [{            // subdocumento CON _id (CRUD de patas)
    accion: 'COMPRA' | 'VENTA', tipo, strike, cantidad, fecha_vencimiento,
    prima, iv, simbolo_occ, griegas: { delta, gamma, theta, vega, rho }
  }],
  analisis: { credito_neto, breakevens: [], max_ganancia, max_perdida,
              ganancia_ilimitada, perdida_ilimitada, griegas_netas: {}, por_contrato: {} },
  broker: { nombre: 'alpaca' | 'webull', orden_id, estado_orden, precio_ejecucion, enviada_en },
  seguimiento: [{ fecha, precio_subyacente, pl_real, pl_previsto }],
  cadena_id,      // ObjectId de cadenas_opciones (opcional)
  estrategia_id,  // UUID de estrategias en Supabase (opcional)
  usuario_id      // UUID de usuarios en Supabase (cuando haya login)
}
// { timestamps: true, versionKey: false }
```
Estados: `BORRADOR` al crear (único editable) → `ENVIADA` al ejecutar → `ABIERTA` al llenarse →
`CERRADA` / `EXPIRADA` / `CANCELADA`.
Supabase: dar de alta "Ratio Spread" y "Backspread" en `estrategias` (revisar antes qué valores acepta en `fase` y `tipo`;
el ejemplo existente usa "F2" y "CON_SUBYACENTE").

## 7. Validaciones y códigos de error
| Regla | Dónde | Si falla |
|---|---|---|
| `variante` RATIO o BACKSPREAD; `tipo` CALL o PUT | Servicio | 400 |
| Calls K1 < K2; puts K1 > K2 | Servicio | 400 |
| Ratio con enteros ≥ 1 y distintos | Servicio | 400 |
| En ratio/backspread, patas del mismo tipo y vencimiento (el motor sí acepta vencimientos distintos para otras estrategias) | Motor | 400 |
| Precio, strikes y volatilidad > 0; T > 0 o fecha futura | Servicio | 400 |
| Probabilidad binomial fuera de [0,1] | F0 (`RangeError`) | 400 |
| Id con formato inválido | Servicio | 400 |
| Registro inexistente | Controlador | 404 |
| Duplicado o registro referenciado (23505 / 23503) | Servicio | 409 |
| Editar, borrar o ejecutar algo que no está en BORRADOR | Servicio | 409 |
| Faltan llaves del broker o Supabase sin configurar | Adaptador / config | 503 |
| El broker rechaza la orden o no responde | Adaptador | 502 con el motivo |
| Error inesperado | Manejador general | 500, registrado en consola |

## 8. Brokers
**Alpaca (paper)** – encabezados `APCA-API-KEY-ID` y `APCA-API-SECRET-KEY`; Node trae `fetch`.
| Uso | Llamada | Función |
|---|---|---|
| Cadena con bid, ask, IV y griegas | `GET {ALPACA_DATA_URL}/v1beta1/options/snapshots/{TICKER}` | `obtenerCadena` |
| Orden multi-leg | `POST {ALPACA_TRADING_URL}/v2/orders` con `order_class: "mleg"` | `enviarOrden` |
| Estado de una orden | `GET {ALPACA_TRADING_URL}/v2/orders/{id}` | `consultarOrden` |
| Historial de órdenes | `GET {ALPACA_TRADING_URL}/v2/orders` | `listarOrdenes` |
| Cuenta | `GET {ALPACA_TRADING_URL}/v2/account` | `obtenerCuenta` |
| Posiciones | `GET {ALPACA_TRADING_URL}/v2/positions` | `obtenerPosiciones` |
| Cancelar | `DELETE {ALPACA_TRADING_URL}/v2/orders/{id}` | `cancelarOrden` |
- Cada pata lleva `symbol` (OCC), `side`, `ratio_qty` y `position_intent`; proporciones simplificadas (1:2, no 2:4).
- Alpaca rechaza patas vendidas descubiertas en una orden multi-leg: el backspread pasa; el ratio spread probablemente no.
- Horario: 9:30 a 16:00 de Nueva York (≈ 7:30 a 14:00 en Mazatlán).

**Webull (sandbox)** – la producción requiere cuenta de corretaje y aprobación (1–2 días hábiles mínimo); el sandbox se
aprueba en minutos. Falta confirmar si permite opciones multi-pierna y si funciona desde México.

## 9. Pruebas y criterios de aceptación
| Nivel | Qué se prueba | Cómo | Fase |
|---|---|---|---|
| Salud | `/health` con y sin servicios | `.http` | 0 |
| Motor | 3 casos de referencia y casos límite | `npm run test:motor` | 1 |
| API | `/analizar`, `/metrics`, `/payoff-matrix`; inválidos 400 | `.http` | 2 |
| API | Todos los CRUD, 404, 409, referencias | `.http` | 3 |
| Broker | Cadena, cuenta y órdenes; IV y delta vs F0 | `.http` + nota | 4 |
| Broker | Backspread ejecutado en paper | `.http` en horario + captura | 6 |
| Acceso | `/auth` y cabeceras de contexto | `.http` | 7 |
| Regresión | `valuar.http`, `iv.http` y demás rutas | `.http` existentes | todas |

## 10. Riesgos y coordinación
| Riesgo | Qué hacemos |
|---|---|
| Alpaca rechaza el ratio spread | Probar primero el backspread; decidir en la fase 6 |
| Webull no aprueba o no funciona desde México | Pedir el sandbox en la fase 0; si no, la demo usa Alpaca |
| Mercado cerrado en la demo | Ejecutar antes en horario y llevar capturas |
| IDs entre Mongo y Supabase | Fase 3: `validarReferencias()` |
| Las [G] son de todo el equipo | Avisar qué [G] hace Ivan; si otro compañero toma una, marcarla como asignada |
| Especificaciones ambiguas de algunas [G] (`/legs`, `/auth`, `x-database`, preselección, coberturas) | Preguntar a Ivan antes de implementarlas |
| Archivos compartidos (`routes/index.js`, services de Supabase, `.env.example`) | Cambios pequeños y avisar al equipo |
| Credenciales filtradas en el .rar | Fase 0: rotarlas y revisar el historial de Git |
