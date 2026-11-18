// ====================================================================================================
// ARCHIVO: routes/indicadores.routes.js  →  RUTAS DE INDICADORES TÉCNICOS
// DIRECCIÓN BASE: /api/v2/indicadores  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as IndicadoresController from '../controllers/indicadores.controller.js';

const router = Router();

/**
 * @openapi
 * /indicadores:
 *   get:
 *     tags: [Indicadores]
 *     summary: Indicadores técnicos de una empresa (RSI, MACD, EMA20, ADX y Bollinger) y su efecto en cada estrategia
 *     description: >
 *       Con las barras diarias de Alpaca (feed IEX, ~200 días) calcula RSI 14, MACD 12/26/9, EMA 20, ADX 14 y
 *       Bollinger 20/2. Regresa un puntaje de −1 (bajista) a +1 (alcista) con el aporte de cada indicador
 *       (tendencia 40%, MACD 35%, RSI 25%), el sesgo (ALCISTA, NEUTRAL o BAJISTA), la fuerza de la tendencia según
 *       el ADX, la evidencia en texto y el efecto en cada estrategia. Si falta algún indicador, degradado=true.
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: NVDA }
 *     responses:
 *       200:
 *         description: "{ ticker, indicadores, puntaje, sesgo, fuerza_tendencia, aportes, evidencia, efecto_por_estrategia }"
 *       400:
 *         description: Falta ticker o es inválido
 *       404:
 *         description: Alpaca no tiene barras de ese ticker
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
// RSI, MACD, EMA20, ADX y Bollinger de una empresa y su efecto en cada estrategia (fórmulas en quant/indicadores.js y quant/tecnico.js).
router.get('/', IndicadoresController.getIndicadores);

export default router;