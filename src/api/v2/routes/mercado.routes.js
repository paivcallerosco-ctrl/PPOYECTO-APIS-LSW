// ====================================================================================================
// ARCHIVO: routes/mercado.routes.js  →  RUTAS DE DATOS DE MERCADO
// DIRECCIÓN BASE: /api/v2/mercado  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as MercadoController from '../controllers/mercado.controller.js';

const router = Router();

/**
 * @openapi
 * /mercado/barras:
 *   get:
 *     tags: [Mercado]
 *     summary: Velas (OHLCV) de una empresa para la gráfica de la PWA, diarias o intradía
 *     description: >
 *       Pide las barras al broker (sin x-broker, Alpaca con feed IEX) y las regresa de la más vieja a la más
 *       nueva. Las usa la gráfica de velas del screener (pwa/). Sin timeframe (o 1Day) son diarias; con 5Min, 15Min,
 *       30Min o 1Hour son intradía (solo para la vista 5H / 1D / 1S de la gráfica). Fuera de horario regresa la
 *       última sesión disponible.
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: TSLA }
 *       - { in: query, name: dias, required: false, schema: { type: integer, default: 200, minimum: 20, maximum: 500 }, description: "Días hábiles (solo 1Day)" }
 *       - { in: query, name: timeframe, required: false, schema: { type: string, enum: [1Day, 5Min, 15Min, 30Min, 1Hour], default: 1Day } }
 *       - { in: query, name: limite, required: false, schema: { type: integer, minimum: 10, maximum: 1000 }, description: "Velas intradía más recientes (solo intradía)" }
 *     responses:
 *       200:
 *         description: "{ ticker, broker, temporalidad, timeframe, intradia, total, ultima_barra, barras: [{ t, o, h, l, c, v }] }"
 *       400:
 *         description: Falta ticker, ticker inválido, timeframe desconocido, o dias / limite fuera de rango
 *       404:
 *         description: El broker no tiene barras de ese ticker
 *       503:
 *         description: Faltan las llaves del broker en el .env
 */
// Velas diarias OHLCV (apertura, máximo, mínimo, cierre, volumen) para la gráfica de la PWA.
router.get('/barras', MercadoController.getBarras);

/**
 * @openapi
 * /mercado/mapa:
 *   get:
 *     tags: [Mercado]
 *     summary: Mapa del mercado (estilo Finviz) con ~110 empresas grandes por sector
 *     description: >
 *       Una sola petición en lote de velas diarias. Por empresa regresa precio, cambio de 1 día, 1 semana y 1 mes y el
 *       volumen promedio en dólares de 20 días (tamaño del cuadro). Incluye las empresas dadas de alta en /underlyings.
 *       Se guarda 5 minutos por broker; refrescar=true lo recalcula.
 *     parameters:
 *       - { in: query, name: refrescar, required: false, schema: { type: boolean } }
 *     responses:
 *       200:
 *         description: "{ actualizado_en, broker, total, suben, bajan, sectores: [...], empresas: [{ ticker, nombre, sector, precio, cambio_1d, cambio_1s, cambio_1m, volumen_usd }] }"
 *       503:
 *         description: Faltan las llaves del broker en el .env
 */
// Mapa del mercado estilo Finviz: ~110 empresas grandes agrupadas por sector, verde si suben y rojo si bajan.
router.get('/mapa', MercadoController.getMapa);

/**
 * @openapi
 * /mercado/diagnostico:
 *   get:
 *     tags: [Mercado]
 *     summary: Revisa paso por paso si el broker entrega lo que necesitan las recomendaciones
 *     description: >
 *       Llaves (solo si existen, nunca su valor), cuenta, precio, velas de 2 años, cadena de opciones (cuántos contratos
 *       traen bid/ask, griegas e IV), noticias, datos con respaldo de Alpaca y el resultado del recomendador para la
 *       empresa. Se puede abrir directo en el navegador: el broker va en ?broker= (o en la cabecera x-broker).
 *     parameters:
 *       - { in: query, name: ticker, required: false, schema: { type: string, default: TSLA } }
 *       - { in: query, name: broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] } }
 *     responses:
 *       200:
 *         description: "{ broker, ticker, resultado, pasos: [{ paso, ok, ms, error?, ... }] }"
 */
// Diagnóstico: revisa paso por paso si el broker entrega lo que necesitan las recomendaciones (y cuánto tarda cada paso).
router.get('/diagnostico', MercadoController.getDiagnostico);

export default router;
