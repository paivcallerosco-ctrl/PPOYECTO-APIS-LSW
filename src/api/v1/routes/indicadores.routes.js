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
router.get('/', IndicadoresController.getIndicadores);

export default router;