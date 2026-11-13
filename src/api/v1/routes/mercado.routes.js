import { Router } from 'express';
import * as MercadoController from '../controllers/mercado.controller.js';

const router = Router();

/**
 * @openapi
 * /mercado/barras:
 *   get:
 *     tags: [Mercado]
 *     summary: Velas diarias (OHLCV) de una empresa para la gráfica de la PWA
 *     description: >
 *       Pide las barras diarias al broker (sin x-broker, Alpaca con feed IEX) y las regresa de la más vieja a la más
 *       nueva. Las usa la gráfica de velas del screener (pwa/).
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: TSLA }
 *       - { in: query, name: dias, required: false, schema: { type: integer, default: 200, minimum: 20, maximum: 500 }, description: "Días hábiles" }
 *     responses:
 *       200:
 *         description: "{ ticker, broker, temporalidad, total, ultima_barra, barras: [{ t, o, h, l, c, v }] }"
 *       400:
 *         description: Falta ticker, ticker inválido o dias fuera de rango
 *       404:
 *         description: El broker no tiene barras de ese ticker
 *       503:
 *         description: Faltan las llaves del broker en el .env
 */
router.get('/barras', MercadoController.getBarras);

export default router;
