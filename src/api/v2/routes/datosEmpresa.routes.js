// ====================================================================================================
// ARCHIVO: routes/datosEmpresa.routes.js  →  RUTAS DE DATOS DE EMPRESA DEL SCREENER
// DIRECCIÓN BASE: /api/v2/calendario, /opciones, /financiero y /volatilidad  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// AQUÍ HAY 4 ROUTERS en un solo archivo (uno por base). index.js importa los 4 por nombre y monta cada uno.
// ====================================================================================================
// Rutas de datos de empresa para el screener (todas de lectura salvo POST /volatilidad/registrar, que pide token).
// Se montan en routes/index.js: /calendario, /opciones, /financiero y /volatilidad.
import { Router } from 'express';
import * as C from '../controllers/datosEmpresa.controller.js';

export const calendarioRouter = Router();
export const opcionesRouter = Router();
export const financieroRouter = Router();
export const volatilidadRouter = Router();

/**
 * @openapi
 * /calendario:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: Calendario de eventos (ex-dividendo, vencimientos mensuales, FOMC y, si hay llave de Finnhub, resultados)
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: WMT }
 *     responses:
 *       200: { description: "{ ticker, hoy, dividendos: { proximo, ultimo }, opex[], fomc[], resultados|null, fuentes }" }
 *       400: { description: Falta el ticker o es inválido }
 *       502: { description: Alpaca no respondió }
 *       503: { description: Faltan las llaves de Alpaca }
 */
// Calendario: ex-dividendo, vencimientos mensuales (OPEX), juntas de la Fed (FOMC) y, si hay llave de Finnhub, reportes de resultados.
calendarioRouter.get('/', C.getCalendario);

/**
 * @openapi
 * /opciones/actividad-inusual:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: Contratos con volumen alto comparado con su open interest (volumen ≥ 100 y volumen/OI ≥ 1)
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: WMT }
 *       - { in: query, name: dias, schema: { type: integer, default: 60, minimum: 1, maximum: 180 }, description: Vencimientos de hoy a N días }
 *     responses:
 *       200: { description: "{ ticker, contratos, volumen_calls, volumen_puts, open_interest_calls, open_interest_puts, put_call_volumen, inusuales[] (cada uno con razones[] y razones_detalle[{ texto, fuente: ESTANDAR|EQUIPO, regla }]: por qué se marcó y de dónde sale cada criterio), total_inusuales }" }
 *       400: { description: ticker o dias inválidos }
 *       502: { description: Alpaca no respondió }
 */
// Actividad inusual: contratos con volumen ≥ 100 y volumen/OI ≥ 1 (hoy se negoció más que todo lo abierto: alguien apostó fuerte).
opcionesRouter.get('/actividad-inusual', C.getActividadInusual);

/**
 * @openapi
 * /opciones/operaciones:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: Operaciones individuales del día (odd lots de la acción, bloques y sweeps de los contratos)
 *     description: >
 *       Lee cada operación (trade) de Alpaca de la sesión más reciente (feed SIP, 15 min de retraso). Acción: muestra
 *       de la última hora con el % de operaciones de menos de 100 acciones (odd lots, condición "I") y bloques de
 *       10,000+ acciones. Contratos (máx. 15, los de /actividad-inusual): operación más grande, bloques (una operación de
 *       100+ contratos) y sweeps (3+ bolsas en el mismo segundo), con razones_detalle[{ texto, fuente, regla }]. Caché 5 min.
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: TSLA }
 *       - { in: query, name: contratos, schema: { type: string }, description: "Símbolos OCC separados por coma (máx. 15, del mismo ticker)", example: TSLA261218C00400000 }
 *     responses:
 *       200: { description: "{ ticker, sesion, ventana, nota, accion: { operaciones, acciones, odd_lots, pct_operaciones_odd, pct_acciones_odd, bloques, mayor, muestra_min }, contratos: { OCC: { operaciones, contratos, mayor, bloques, sweeps, razones_detalle[] } } }" }
 *       400: { description: ticker inválido, símbolo OCC inválido, de otro ticker o más de 15 }
 *       502: { description: Alpaca no respondió }
 */
// Operaciones individuales: el detalle fino de por qué se marcó un contrato (odd lots, bloques, sweeps).
opcionesRouter.get('/operaciones', C.getOperaciones);

/**
 * @openapi
 * /financiero:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: Fundamentales con los reportes 10-K de la SEC (EDGAR) y el precio de Alpaca
 *     description: Capitalización, P/E, deuda/EBITDA, Altman Z, Piotroski (9 criterios), crecimiento de ingresos y margen operativo. Necesita SEC_USER_AGENT en el .env.
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: WMT }
 *     responses:
 *       200: { description: "{ ticker, empresa, precio, cap_mercado, pe, deuda_ebitda, altman_z, altman_zona, piotroski, piotroski_criterios, crec_ingresos, margen_operativo, fecha_reporte, fuente }" }
 *       400: { description: Falta el ticker o es inválido }
 *       404: { description: La SEC no tiene la empresa o no hay 10-K }
 *       502: { description: La SEC no respondió }
 *       503: { description: Falta SEC_USER_AGENT en el .env }
 */
// Financiero: fundamentales de los reportes 10-K de la SEC (EDGAR) + precio de Alpaca; se guardan 24 h en Mongo para no pedirlos cada vez.
financieroRouter.get('/', C.getFinanciero);

/**
 * @openapi
 * /volatilidad:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: IV real en el dinero (Alpaca, vencimiento mensual más cercano a 30 días); guarda la del día y da IV Rank con 20+ días de historia
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: WMT }
 *     responses:
 *       200: { description: "{ ticker, fecha, precio, iv, vencimiento, contratos, strikes, spread, dias_historia, iv_rank|null, iv_percentil|null, registrado }" }
 *       400: { description: Falta el ticker o es inválido }
 *       404: { description: Sin cotizaciones con IV }
 *       502: { description: Alpaca no respondió }
 * /volatilidad/iv-rank:
 *   get:
 *     tags: [Datos de empresa]
 *     summary: IV Rank y percentil con el historial guardado (no consulta Alpaca)
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: WMT }
 *     responses:
 *       200: { description: "{ ticker, fecha, iv, dias_historia, iv_rank|null, iv_percentil|null }" }
 *       400: { description: Falta el ticker o es inválido }
 *       503: { description: La base de datos no está conectada }
 * /volatilidad/registrar:
 *   post:
 *     tags: [Datos de empresa]
 *     summary: Registra la IV de hoy de varias empresas (para correrlo una vez al día). Pide token.
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { tickers: { type: array, items: { type: string } } } }
 *           example: { tickers: [WMT, AAPL, TSLA] }
 *     responses:
 *       200: { description: "{ fecha, resultados: [{ ticker, iv, registrado } | { ticker, error }] }" }
 *       400: { description: tickers vacío, con más de 50 o con un ticker inválido }
 *       401: { description: Falta el token }
 */
// Volatilidad: IV real en el dinero (vencimiento mensual más cercano a 30 días); guarda la del día y, con 20+ días guardados, da IV Rank.
//   /iv-rank = solo con lo guardado (no llama a Alpaca): dónde está la IV de hoy entre su mínimo (0) y su máximo (100).
//   /registrar (POST, con token) guarda la IV de hoy de varias empresas en Mongo (iv_historial); se corre una vez al día.
volatilidadRouter.get('/', C.getVolatilidad);
volatilidadRouter.get('/iv-rank', C.getIvRank);
volatilidadRouter.post('/registrar', C.postRegistrarIv);
