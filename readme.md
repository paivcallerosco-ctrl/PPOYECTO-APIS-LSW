# 📈 Options Quant API — Equipo 2 "Balines"

**Laboratorio de Servicios Web · Ingeniería en Sistemas Computacionales · TecNM campus Tepic · 5A**

API REST (Node.js + Express) y PWA (React + TypeScript) que **recomienda automáticamente las mejores empresas para cuatro
estrategias de opciones** (The Wheel, PMCC con LEAPS, Ratio Spread / Backspread y Gamma Scalping), califica cada contrato con
**13 cores** (técnico, volatilidad, noticias, calendario, fundamentales, Monte Carlo, backtest…), proyecta las próximas 2 semanas
de velas y manda las órdenes a brokers en modo **paper** (Alpaca, Webull e Interactive Brokers).

## 🌎 Overview (English)

*Options Quant API* is a REST API built with Node.js and Express, plus a Progressive Web App built with React and TypeScript.
It automatically scans about 500 US stocks with listed options and recommends the best candidates for four option strategies:
**The Wheel** (cash-secured puts and covered calls), the **Poor Man's Covered Call** (a LEAPS call plus a short call),
**Ratio Spreads / Backspreads**, and **Gamma Scalping** (a long straddle hedged with shares).
Each suggested contract is scored by 13 independent "cores" (trend, support and resistance, technical indicators, implied vs.
historical volatility, news, earnings calendar, liquidity, company financials such as the Altman Z-score, a Monte Carlo
simulation and a historical backtest) and shown with a traffic light: green, yellow or red.
The app also projects the next two weeks of price candles with a walk-forward backtested model, and evaluates the best entry
day and strike within the next 15 days. Orders are sent only to paper-trading accounts, with protection against duplicate orders.
The project was developed with **Spec-Driven Development** (OpenSpec) and is covered by unit, integration and contract tests (Pact).

**Keywords:** options trading · The Wheel · PMCC · LEAPS · ratio spread · backspread · gamma scalping · Black-Scholes ·
Greeks · implied volatility · Monte Carlo · backtesting · REST API · Express · React · PWA · MongoDB · Supabase · Alpaca · Webull.

## 👥 Equipo

- Calleros Cortez Pablo
- Duran Castañeda Luis
- Miramontes Huerta Erick
- Rivera Gonzalez Kevin
- Silva Herrera Erick
- Zandoval Jacobo Zaid
- Zapien Garcia Roberto

## 📒 Notas del proyecto (Evernote)

Cada tema está explicado paso a paso en Evernote.

| # | Nota | Enlace |
| :--- | :--- | :--- |
| 1.1 | OpenSpec: desarrollo dirigido por especificaciones | [Abrir nota](https://share.evernote.com/note/b21fee8c-60e3-1ebc-30cd-2a1e596871c4) |
| 1.2 | Arquitectura del proyecto y cómo levantarlo | [Abrir nota](https://share.evernote.com/note/ee55ef0f-5707-5651-08a7-3733316d44b0) |
| 1.3 | Autenticación, usuarios y contexto de cada petición | [Abrir nota](https://share.evernote.com/note/2fc18ce2-ba06-0893-0925-43126d0c642d) |
| 1.4 | Motor F0: Black-Scholes, binomial, IV y multipierna | [Abrir nota](https://share.evernote.com/note/f24b35d2-8b86-5439-d46b-cc90c3a98678) |
| 1.5.2 | The Wheel: recomendador y flujo en la interfaz | [Abrir nota](https://share.evernote.com/note/8b2cbffc-16b0-ad53-0f41-54de761f3579) |
| 1.5.2.1 | Wheel | [Abrir nota](https://share.evernote.com/note/5ddc02e5-6bad-ec36-d67a-259e829a8468) |
| 1.5.3 | PMCC: Poor Man's Covered Call | [Abrir nota](https://share.evernote.com/note/12823594-5afb-d11a-4c5b-a52ff3e3319d) |
| 1.5.3.1 | Recomendaciones PMCC: cómo se escogen las mejores empresas | [Abrir nota](https://share.evernote.com/note/f222f230-22dc-b3e1-bcbb-71a9db084d6b) |
| 1.5.4 | Ratio Spread y Backspread | [Abrir nota](https://share.evernote.com/note/d07280bc-7a81-7a13-fc06-824187b5c056) |
| 1.5.5 | Gamma Scalping | [Abrir nota](https://share.evernote.com/note/1ee73031-55df-d867-95ce-1e6c4acbaaf6) |
| 1.5.5.1 | Gamma Scalping | [Abrir nota](https://share.evernote.com/note/06b4678c-4603-efac-4b09-86e092d4cc48) |
| 1.5.6 | Coberturas: Protective Put y Collar | [Abrir nota](https://share.evernote.com/note/3bc01d49-0376-a1b3-0c4c-799a5130e2b7) |
| 1.6.1 | Mercado y recomendaciones | [Abrir nota](https://share.evernote.com/note/2c66adc2-9e0a-e496-96d8-3d1e6c378f6e) |
| 1.6.2 | Screener: análisis de una empresa | [Abrir nota](https://share.evernote.com/note/00a0a544-cb27-6023-ab0a-08c228fb8d8c) |
| 1.6.3 | Los 13 cores: cómo se califica un contrato | [Abrir nota](https://share.evernote.com/note/1d25f0b1-09af-9f1e-acf8-326ab5e8c9e6) |
| 1.7 | Brokers: Alpaca, Webull e Interactive Brokers | [Abrir nota](https://share.evernote.com/note/1f38e92f-614f-796c-4a8c-4557a7b82443) |
| 1.8 | Seguridad de las órdenes y pruebas | [Abrir nota](https://share.evernote.com/note/02b562d8-af40-ea65-a1ac-8662a86bc7fa) |
| 1.9| Cores Monte Carlo y Backtesting | https://share.evernote.com/note/d4b8ad88-b388-510c-93ce-4fa8116a3ee3  |

## 🎥 Videos de la interfaz

Recorrido completo de la PWA en el orden en que se usa: entrada, Mercado, Screener, las 4 estrategias, Posiciones y Órdenes
(videos de 5 minutos en Google Drive).

| # | Video | Explica | Enlace |
| :--- | :--- | :--- | :--- |
| 1 | Presentación y recorrido completo | Zaid | [Ver video](https://drive.google.com/file/d/1oOsBlirEGbwWm6dBn3ekd_qYRBO_3_gS/view?usp=sharing) |
| 2 | Cuenta, inicio de sesión y barra superior | — | *(pendiente)* |
| 3 | Mapa del mercado | Erick Miramontes | [Ver video](https://drive.google.com/drive/folders/1g7OSizKTuLayT1IltpVZx6ipdL55p8fw?usp=sharing) |
| 4 | Recomendaciones | — | *(pendiente)* |
| 5 | "Estrategias de": Alpaca contra Webull | Erick Miramontes | [Ver video](https://drive.google.com/drive/folders/1NFI2acDnj5Hy5doPdpRov5h1b-lKVwOP?usp=sharing) |
| 6 | Screener: encabezado | Erick Miramontes | [Ver video](https://drive.google.com/drive/folders/1NFI2acDnj5Hy5doPdpRov5h1b-lKVwOP?usp=sharing) |
| 7 | Gráfica de velas y capas | — | *(pendiente)* |
| 8 | Intradía y bitácora de señales | Kevin | [Ver video](https://drive.google.com/file/d/1mi93mM3t5ke7oYHyPgUy1ygP27BKmk9H/view?usp=sharing) |
| 9 | Actividad de opciones, noticias y calendario | — | *(pendiente)* |
| 10 | Proyección de 2 semanas | Kevin | [Ver video](https://drive.google.com/file/d/1YJsinWRtzsjrhwm1PtBXwQLo_WKbSd90/view?usp=sharing) |
| 11 | Los 13 cores y el desglose | Luis | [Ver video](https://drive.google.com/file/d/1WStQhQMcVgA7fcFrvaY6esxLsA6LeOiV/view?usp=drive_link) |
| 12 | Monte Carlo, Backtest, semáforo y veredicto | Zaid | [Ver video](https://drive.google.com/file/d/1O8_CdJJt_1oiGhuvUqtzD1wmAlYJDHj3/view?usp=sharing) |
| 13 | Los próximos 15 días y el Panel operativo | — | *(pendiente)* |
| 14 | The Wheel completo | Luis | [Ver video](https://drive.google.com/file/d/1lK9te0qD1i9Wn96L6B0AqjCR4q4aCyfQ/view?usp=drive_link) |
| 15 | PMCC completo | Kevin | [Ver video](https://drive.google.com/file/d/1bkpFfDtJyFYYy4QCRBwVSIcJ6oNTocGP/view?usp=sharing) |
| 16 | Ratio Spread / Backspread completo | — | *(pendiente)* |
| 17 | Gamma Scalping completo | Zaid | [Ver video](https://drive.google.com/file/d/1X0VsGpZsWw0D_X1jB0hv3h0gFhVs-EgG/view?usp=sharing) |
| 18 | Posiciones, Órdenes y Usuarios | Luis | [Ver video](https://drive.google.com/file/d/1rqjRgiqCMzE3eQQ2WA4m4RqC-lf5omip/view?usp=drive_link) |

## 🗂️ Estructura del proyecto

```
PPOYECTO-APIS-LSW/
├── src/                          # Backend (Node.js + Express 5, Babel)
│   ├── index.js                  # Arranque del servidor (puerto 3020) y precalentado de recomendaciones
│   ├── app.js                    # Express: CORS, límite de peticiones, rutas v1 y v2, Swagger
│   ├── config/                   # .env, MongoDB (Mongoose) y Supabase
│   ├── middlewares/              # Contexto (x-broker, x-mode, x-database), token JWT, monitoreo y formato de respuestas
│   └── api/
│       ├── v2/                   # ★ API actual (/api/v2)
│       │   ├── routes/           # Las URLs de cada recurso (el "menú" de la API)
│       │   ├── controllers/      # Leen la petición y llaman al servicio
│       │   ├── services/         # Lógica: estrategias, recomendadores, mercado, noticias, órdenes
│       │   │   └── brokers/      # Adaptadores de Alpaca, Webull e IBKR + fila/memoria de Alpaca
│       │   ├── quant/            # Matemática pura: Black-Scholes, binomial, IV, multipierna, indicadores
│       │   ├── models/           # Esquemas de MongoDB (posiciones, PMCC, ratio, gamma, coberturas, IV, empresas…)
│       │   ├── utils/            # Símbolos OCC, mercado, reglas del PMCC, lista de respaldo del S&P 500
│       │   └── docs/             # Swagger / OpenAPI
│       └── v1/                   # Versión anterior (solo /health y /auth); se conserva a propósito (ver LEEME.md)
├── pwa/                          # Interfaz (React 18 + TypeScript + Vite)
│   ├── src/
│   │   ├── pages/                # Mercado (mapa), Screener, Posiciones, Órdenes, Login
│   │   ├── components/           # Gráfica de velas, panel de cores, semáforo, recomendaciones, tabla de 15 días…
│   │   ├── lib/                  # Cores, estrategias, Monte Carlo, proyección de velas, entrada a 15 días
│   │   ├── hooks/                # Descarga y memoria de datos de mercado y recomendaciones
│   │   ├── services/             # Cliente de la API (screenerApi.ts)
│   │   └── types/                # Tipos de TypeScript
│   └── tests/                    # Pruebas de la PWA (npm run pwa:test)
├── tests/                        # Pruebas del backend: unitarias, integración y contrato (Pact)
├── openspec/                     # Especificaciones (Spec-Driven Development)
├── request/                      # Peticiones listas para probar (.http, extensión REST Client)
├── scripts/                      # Crear usuario, sembrar empresas, limpiar pruebas, Webull
├── docs/                         # Guías y reportes
├── pacts/                        # Contratos Pact generados
├── .github/workflows/            # Pruebas automáticas en cada push (GitHub Actions)
├── .env.example                  # Plantilla del .env (sin llaves reales)
└── COMO-CORRER-EL-PROYECTO.md    # Guía de 87 pasos para correrlo desde cero
```

## ▶️ Cómo correrlo (resumen)

La guía completa, paso a paso (Git, `npm install`, cuentas de MongoDB, Supabase, Alpaca y Webull, `.env`, crear tu cuenta),
está en **[COMO-CORRER-EL-PROYECTO.md](COMO-CORRER-EL-PROYECTO.md)**.

```powershell
git clone https://github.com/paivcallerosco-ctrl/PPOYECTO-APIS-LSW.git
cd PPOYECTO-APIS-LSW
npm install
npm run pwa:instalar
copy .env.example .env      # y llénalo con tus cuentas
npm run dev                 # terminal 1: backend en http://localhost:3020/api/v2
npm run pwa                 # terminal 2: PWA en http://localhost:5173
```

---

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

2. **Crea tu `.env`** copiando `.env.example` (`copy .env.example .env`) y poniendo tus propios valores.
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
Si Webull pide aprobar el acceso en su app (2FA), la API responde 503 hasta que lo apruebes.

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

---

## 📊 Evidencia de SDD (Desarrollo guiado por especificaciones)

| Componente / API | | Optimizado Manualmente (Refactor) |
| :--- | :--- | :--- |
| **Motor F0** (`valuar.js`) | Fórmulas BS y Binomial básicas. | Se agregaron dividendos (`q`), validación de `p∈[0,1]`, y precisión `cdfNormal`. |
| **Multi-pierna** (`multipierna.js`) | Cruce de patas CALL/PUT. | Búsqueda de breakevens por bisección, griegas netas y `RangeError` para HTTP 400. |
| **The Wheel** (`wheel.service.js`) | Estructura de crear/avanzar el ciclo. | Transacciones Mongoose (evita datos huérfanos), costo base ajustado y validación de strikes. |
| **Gamma Scalping** (`gammaScalping.service.js`) | Endpoint de análisis inicial. | Se validó el body vacío (devolvía 500) y se usó `conMotor` para 400. |
| **Recomendaciones** (`recomendaciones.service.js`) | Consulta en vivo a Alpaca. | Memoria por broker (5 min abierto / 60 min cerrado), precalentado al arrancar y aviso de capital por empresa (ya no filtra por el saldo de cada cuenta). |
| **Noticias e indicadores** (`noticias.service.js`, `indicadores.js`) | Lectura de noticias e indicadores técnicos. | Clasificación por peso y tono (24 h pesan el doble), efecto por estrategia y validación de RSI/MACD/ADX contra pandas. |
| **PMCC** (`pmcc.service.js`) | Análisis, optimizador y orden mleg. | Regla ancho > débito acumulado, rol pendiente hasta que Alpaca llena y primas del modelo bloqueadas para ejecutar. |
| **Ratio Spread** (`ratioSpread*.service.js`) | CRUD de posiciones y patas. | Validación de símbolos OCC contra cada pata y rechazo documentado de patas descubiertas. |
| **The Wheel: operación** (`wheel.service.js`) | Ejecutar y seguimiento en Alpaca. | Cerrar con la regla del 50 %, rolar con orden mleg y crédito mínimo, detectar asignaciones (OPASN/OPEXP) y costo base con puts rolados. |
| **Envío sin duplicar** (`ordenSegura.service.js`) | Envío directo de la orden. | Candado atómico en MongoDB + `client_order_id`: comprobado que antes se mandaban 2 órdenes con dos clics. |
| **Coberturas** (`coberturas.service.js`) | Orden a mercado inmediata. | Rehecho: analizar → BORRADOR → orden límite; exige múltiplos de 100 y las acciones en la cuenta. |
| **Autenticación y contexto** (`auth.service.js`, `contexto.middleware.js`) | Plan de la Fase 7. | JWT con bcrypt, rutas de escritura protegidas (503 sin secreto), `x-broker` / `x-mode` / `x-database` con AsyncLocalStorage. |
