## 📊 Evidencia de SDD (Desarrollo guiado por especificaciones)

| Componente / API | Implementado con IA | Optimizado Manualmente (Refactor) |
| :--- | :--- | :--- |
| **Motor F0** (`valuar.js`) | Fórmulas BS y Binomial básicas. | Se agregaron dividendos (`q`), validación de `p∈[0,1]`, y precisión `cdfNormal`. |
| **Multi-pierna** (`multipierna.js`) | Cruce de patas CALL/PUT. | Búsqueda de breakevens por bisección, griegas netas y `RangeError` para HTTP 400. |
| **The Wheel** (`wheel.service.js`) | Estructura de crear/avanzar el ciclo. | Transacciones Mongoose (evita datos huérfanos), costo base ajustado y validación de strikes. |
| **Gamma Scalping** (`gammaScalping.service.js`) | Endpoint de análisis inicial. | Se validó el body vacío (devolvía 500) y se usó `conMotor` para 400. |
| **Recomendaciones** (`recomendaciones.service.js`) | Consulta en vivo a Alpaca. | Sistema de caché en memoria (cada 5 min) y filtro por poder de compra. |
| **Noticias e indicadores** (`noticias.service.js`, `indicadores.js`) | Lectura de noticias e indicadores técnicos. | Clasificación por peso y tono (24 h pesan el doble), efecto por estrategia y validación de RSI/MACD/ADX contra pandas. |
| **PMCC** (`pmcc.service.js`) | Análisis, optimizador y orden mleg. | Regla ancho > débito acumulado, rol pendiente hasta que Alpaca llena y primas del modelo bloqueadas para ejecutar. |
| **Ratio Spread** (`ratioSpread*.service.js`) | CRUD de posiciones y patas. | Validación de símbolos OCC contra cada pata y rechazo documentado de patas descubiertas. |
| **The Wheel: operación** (`wheel.service.js`) | Ejecutar y seguimiento en Alpaca. | Cerrar con la regla del 50 %, rolar con orden mleg y crédito mínimo, detectar asignaciones (OPASN/OPEXP) y costo base con puts rolados. |
| **Envío sin duplicar** (`ordenSegura.service.js`) | Envío directo de la orden. | Candado atómico en MongoDB + `client_order_id`: comprobado que antes se mandaban 2 órdenes con dos clics. |
| **Coberturas** (`coberturas.service.js`) | Orden a mercado inmediata. | Rehecho: analizar → BORRADOR → orden límite; exige múltiplos de 100 y las acciones en la cuenta. |
| **Autenticación y contexto** (`auth.service.js`, `contexto.middleware.js`) | Plan de la Fase 7. | JWT con bcrypt, rutas de escritura protegidas (503 sin secreto), `x-broker` / `x-mode` / `x-database` con AsyncLocalStorage. |

# 📈 Options Quant API

API RESTful desarrollada en Node.js y Express para la valuación de opciones financieras, gestión de estrategias (The Wheel, PMCC, Ratio Spread, Gamma Scalping) y conexión con el broker **Alpaca** (Paper Trading).

## 🚀 Tecnologías y Arquitectura
- **Backend:** Node.js 22, Express 5, Babel (ES6).
- **Bases de Datos:** MongoDB Atlas (Mongoose) y PostgreSQL (Supabase).
- **Motor Cuantitativo:** Implementación propia de Black-Scholes, Griegas, Binomial CRR y Volatilidad Implícita.
- **Metodología:** Spec-Driven Development (OpenSpec, carpeta `openspec/`).
- **Broker:** Alpaca API (Paper Trading).
- **Capas:** `routes` → `controllers` → `services` → `quant` (matemática pura) y `models` (MongoDB).

---

## ⚙️ Instalación y Configuración

1. **Clona el repositorio e instala las dependencias:**
   ```bash
   git clone <URL_DE_TU_REPOSITORIO>
   cd PPOYECTO-APIS-LSW
   npm install
   ```

2. **Crea tu `.env`** copiando `.env.example` y poniendo tus propios valores.
   **Nunca subas el `.env` al repositorio** (ya está en `.gitignore`) ni pongas llaves reales en `.env.example`.

   | Variable | Para qué sirve | Si no la pones |
   | :--- | :--- | :--- |
   | `PORT` | Puerto del servidor | `3020` |
   | `API_URL` | Prefijo de la versión anterior (v1). La v2 siempre es `/api/v2` | `/api/v1` |
   | `NODE_ENV` | `development` o `production` | `development` |
   | `CONNECTION_STRING` | Cadena de conexión de MongoDB Atlas | MongoDB local |
   | `DATABASE` | Nombre de la base en MongoDB | `db_default` |
   | `SUPABASE_URL`, `SUPABASE_KEY` | Proyecto de Supabase (usuarios, estrategias, resultados) | Esas rutas responden 503 |
   | `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Llaves de Alpaca **paper** | Las rutas de Alpaca responden 503 |
   | `ALPACA_TRADING_URL`, `ALPACA_DATA_URL` | URLs base de Alpaca, sin `/v2` | `https://paper-api.alpaca.markets` y `https://data.alpaca.markets` |
   | `ALPACA_TIMEOUT_MS` | Tiempo máximo de espera a Alpaca | `15000` |
   | `CORS_ORIGENES` | Orígenes permitidos, separados por coma | Todos en desarrollo, ninguno en producción |
   | `TRUST_PROXY` | `1` detrás de un proxy (Render) para leer la IP real | `0` |
   | `JWT_SECRET` | Secreto para firmar los tokens de `POST /auth` (una cadena larga y aleatoria) | Las rutas que guardan o mandan órdenes responden 503 |
   | `JWT_EXPIRA` | Duración del token | `8h` |
   | `WEBULL_APP_KEY`, `WEBULL_APP_SECRET` | Llaves de la OpenAPI de Webull | `x-broker: webull` responde 503 |
   | `WEBULL_ACCOUNT_ID` | Cuenta de Webull | La primera de `/trading/accounts/list` |
   | `WEBULL_API_URL`, `WEBULL_DATA_URL` | Hosts de Webull (trading y datos) | `https://api.sandbox.webull.com` (paper); datos = el mismo |
   | `WEBULL_PERMITIR_REAL`, `WEBULL_TIMEOUT_MS`, `WEBULL_MAX_CONTRATOS` | Permitir el host real; espera máxima; contratos por cadena | `false`, `15000`, `200` |
   | `IBKR_ACCOUNT_ID` | Cuenta **paper** de Interactive Brokers (empieza con `DU`) | `x-broker: ibkr` responde 503 |
   | `IBKR_GATEWAY_URL` | URL del Client Portal Gateway corriendo en tu computadora | `https://localhost:5000/v1/api` |
   | `IBKR_MAX_STRIKES` | Strikes por mes que pide la cadena de IBKR (un contrato por petición) | `12` |
   | `IBKR_TIMEOUT_MS`, `IBKR_VERIFICAR_TLS`, `IBKR_PERMITIR_REAL` | Espera máxima; verificar el certificado (solo si no es localhost); permitir cuentas reales | `15000`, `false`, `false` |

   > Si MongoDB Atlas da `querySrv EBADRESP`, es el DNS de tu red: cambia el DNS a 8.8.8.8 / 1.1.1.1 y corre
   > `ipconfig /flushdns`, o usa la cadena de conexión sin `+srv` que da Atlas.

## ▶️ Cómo arrancar

```bash
npm run dev      # desarrollo: recarga sola al guardar (nodemon + Babel)
npm run build    # compila src/ a dist/
npm start        # producción: corre dist/index.js
```

- **API v2 (la actual, todas las rutas):** `http://localhost:3020/api/v2`
- Swagger v2 (todas las rutas, con ejemplos): `http://localhost:3020/api/v2/api-docs`
- Contrato OpenAPI en JSON: `GET /api/v2/sp/json` · Salud: `GET /api/v2/health`
- **API v1 (versión anterior):** `http://localhost:3020/api/v1` solo conserva `/health` y `/auth`; cualquier otra ruta
  responde 404 diciendo que ahora está en `/api/v2`. Swagger v1: `http://localhost:3020/api/v1/api-docs`.
- Peticiones listas para probar: carpeta `request/` (extensión **REST Client** de VS Code).

### 🖥️ Interfaz (PWA del screener, carpeta `pwa/`)

```bash
npm run dev            # terminal 1: el backend
npm run pwa:instalar   # terminal 2, solo la primera vez
npm run pwa            # terminal 2: abre http://localhost:5173
npm run pwa:build      # versión de producción en pwa/dist (instalable como app)
```

Secciones: **Screener** (velas reales de `/mercado/barras`, noticias reales y recomendaciones reales con guardar → ejecutar),
**Posiciones** (seguimiento, ejecutar o eliminar borradores de cada estrategia) y **Órdenes** (órdenes de Alpaca, cancelar).
Ver `pwa/README.md`.

### 🔑 Sesión (token)
Las rutas que **guardan o mandan órdenes** (POST, PUT, DELETE) piden `Authorization: Bearer <token>`. Las de cálculo
(`/analizar`, `/optimizar`, `/sugerir`, `/quant/*`, `/metrics`, `/payoff-matrix`) y todas las GET son libres.
1. `POST /api/v2/auth` (o `/api/v1/auth`, el token sirve en las dos) con `{ "email", "password" }` de un usuario de Supabase (o `x-database: mongo`). Ver `request/auth.http`.
2. En Swagger: botón **Authorize** y pega el token. En los `.http`: pégalo en la línea `@token` del archivo.

Cabeceras opcionales: `x-broker` (`alpaca` | `webull` | `ibkr`), `x-mode` (`online` | `offline`: solo base local) y `x-database` (`supabase` | `mongo`).

### Interactive Brokers (`x-broker: ibkr`)
IBKR no da llaves: se usa su **Client Portal Gateway** (Java) en la misma computadora que la API.
1. Descarga el gateway de IBKR, descomprímelo y corre `bin\run.bat root\conf.yaml` (necesita Java 8u192 o más nuevo).
2. Abre `https://localhost:5000`, acepta el certificado e inicia sesión con tu usuario **paper**.
3. En el `.env`: `IBKR_ACCOUNT_ID=DU...` (tu cuenta paper). Reinicia la API.
4. Manda `x-broker: ibkr` al **ejecutar**. La posición guarda el broker (`broker.nombre`): `/seguimiento`, `/cerrar` y `/rolar`
   van solos a IBKR aunque no mandes la cabecera (si mandas otra, responde 409). Ver `request/ibkr.http`.

Límites: solo cuentas paper; sin noticias ni detección automática de asignaciones (501); la cadena trae hasta `IBKR_MAX_STRIKES`
strikes por mes.

### Webull (`x-broker: webull`)
Implementado y probado contra un Webull **simulado**, pero no contra Webull real: su OpenAPI pide una cuenta con teléfono de EE. UU.
La firma (HMAC-SHA256) se comprobó contra firmas generadas con el SDK oficial de Webull; los nombres de los campos de las respuestas
no vienen en el SDK y están marcados `SIN VERIFICAR` en `webull.adapter.js`. Por defecto usa el sandbox; con el host real no manda
órdenes salvo `WEBULL_PERMITIR_REAL=true`. Si Webull pide aprobar el acceso en su app (2FA), la API responde 503 hasta que lo apruebes.

## 🧪 Pruebas

| Comando | Qué prueba | Necesita |
| :--- | :--- | :--- |
| `npm run test:unit` | Motor, estrategias, recomendaciones, noticias, indicadores, el adaptador de Alpaca y las **rutas por HTTP** (códigos 200/400/404/409/422/500) | Nada (usa stubs) |
| `npm run test:motor` | Casos de referencia del motor multi-pierna | Nada |
| `npm run test:gamma` | Gamma Scalping y su recomendación | Nada |
| `npm run test:contrato` | Contratos **Pact** de PMCC, The Wheel (analizar, crear y resumen), Ratio y Gamma | `npm run dev` corriendo, MongoDB y `JWT_SECRET` |
| `npm run test:integracion` | Peticiones HTTP reales: ciclo completo del Wheel, CRUD de Ratio, Gamma, Coberturas, PMCC y sesión. Borran lo que crean; no mandan órdenes | `npm run dev` corriendo, MongoDB y `JWT_SECRET` |
| `npm run limpiar:wheel` | Muestra (y con `-- --confirmar` borra) las posiciones de prueba del Wheel que nunca se mandaron a Alpaca | `.env` con MongoDB |

GitHub Actions (`.github/workflows/pruebas.yml`) corre en cada push: compilar, `test:unit`, levanta una MongoDB vacía
(con réplica) y el servidor, y corre los contratos Pact y las pruebas de integración.

## 🗺️ Rutas principales

| Grupo | Base | Qué hace |
| :--- | :--- | :--- |
| The Wheel | `/estrategias/wheel` | analizar, crear, ejecutar en Alpaca, seguimiento, avanzar, **cerrar**, **rolar**, **detectar** asignación/expiración, resumen y P/L en vivo del ciclo, sincronizar |
| PMCC | `/estrategias/pmcc` | analizar, optimizar con la cadena real, guardar, ejecutar, rolar el corto, seguimiento |
| Ratio Spread | `/estrategias/ratio-spread` | analizar, sugerir strikes, guardar, piernas, ejecutar, seguimiento |
| Gamma Scalping | `/estrategias/gamma-scalping` | analizar, guardar, seguimiento, ajustar la cobertura |
| Recomendaciones | `/recomendaciones` | las mejores empresas por estrategia (libre, `?estrategia=` o `?ticker=`) con noticias e indicadores |
| Mercado | `/cadenas-opciones/{ticker}/vivo`, `/noticias`, `/indicadores`, `/mercado/barras` | cadena en vivo, noticias, análisis técnico y velas diarias para la gráfica de la PWA |
| Coberturas | `/protective-put`, `/collar-spread`, `/coberturas` | analizar, guardar, ejecutar (orden límite) y seguimiento de un put de protección o un collar |
| Sesión | `/auth` | inicia sesión y da el token; `/auth/yo` dice de quién es |
| Broker | `/account`, `/orders` | cuenta y órdenes de Alpaca paper (o IBKR / Webull con `x-broker`) |
| Motor | `/quant/valuar`, `/quant/iv`, `/metrics`, `/payoff-matrix` | Black-Scholes, binomial, IV y métricas multi-pierna |

El detalle de cada ruta (cuerpo, respuestas y errores) está en Swagger.

## 🔒 Seguridad
- Las llaves de los brokers viven solo en el `.env` del servidor; nunca en la PWA ni en el repositorio.
- Un error 500 nunca muestra detalles internos (lo revisa `tests/rutas.unit.test.js`).
- Las órdenes llevan `client_order_id` y un candado en MongoDB para no mandarse dos veces (Wheel, PMCC, Ratio y Coberturas).
- Las rutas que guardan o mandan órdenes piden token (`POST /auth`); sin `JWT_SECRET` en el `.env` responden 503, nunca quedan abiertas.
