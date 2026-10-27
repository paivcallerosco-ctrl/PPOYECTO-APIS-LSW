import { Router } from 'express';
import * as RecomendacionesController from '../controllers/recomendaciones.controller.js';

const router = Router();

/**
 * @openapi
 * /recomendaciones:
 *   get:
 *     tags: [Recomendaciones]
 *     summary: Las 5 mejores empresas para operar The Wheel ahora mismo
 *     description: |
 *       Devuelve las mejores recomendaciones calculadas en tiempo real.
 *       Usa datos de Alpaca y se actualiza automáticamente cada 5 minutos.
 *       Incluye el poder de compra disponible para filtrar solo opciones que puedas pagar.
 *     responses:
 *       200:
 *         description: Lista de recomendaciones
 *         content:
 *           application/json:
 *             example:
 *               message: "Recomendaciones obtenidas."
 *               data:
 *                 actualizado_en: "2026-10-26T18:30:00.000Z"
 *                 mercado_abierto: true
 *                 poder_compra: 100000
 *                 wheel:
 *                   - ticker: AAPL
 *                     spot: 345.20
 *                     strike_sugerido: 340
 *                     colateral: 34000
 *                     hv_20d: 22.5
 *                     iv: 34.1
 *                     delta: -0.2510
 *                     score: 14.5
 *                     motivo: "IV (34.1%) > HV (22.5%) — Buena prima"
 */
router.get('/', RecomendacionesController.getRecomendaciones);

export default router;