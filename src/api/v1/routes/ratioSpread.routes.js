import { Router } from 'express';
import * as RatioSpreadController from '../controllers/ratioSpread.controller.js';
import * as PosicionesController from '../controllers/ratioSpreadPosiciones.controller.js';
const router = Router();

/**
 * @openapi
 * /estrategias/ratio-spread/analizar:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Analiza un Ratio Spread / Backspread sin guardar
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               variante: { type: string, enum: [RATIO, BACKSPREAD] }
 *               tipo: { type: string, enum: [CALL, PUT] }
 *               k1: { type: number }
 *               k2: { type: number }
 *               mercado: { type: object }
 *     responses:
 *       200: { description: Análisis calculado }
 */
router.post('/analizar', RatioSpreadController.analizar);

/**
 * @openapi
 * /estrategias/ratio-spread/sugerir:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Sugiere los mejores strikes (K1 ~0.50, K2 ~0.30)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string }
 *               tipo: { type: string }
 *               vencimiento: { type: string }
 *     responses:
 *       200: { description: Top de combinaciones }
 */
router.post('/sugerir', RatioSpreadController.sugerir);

/**
 * @openapi
 * /estrategias/ratio-spread/cadena/{ticker}:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Obtiene la cadena real de opciones
 *     parameters:
 *       - in: path
 *         name: ticker
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Cadena obtenida }
 */
router.get('/cadena/:ticker', RatioSpreadController.getCadena);

/**
 * @openapi
 * /estrategias/ratio-spread:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Lista posiciones guardadas
 *     responses:
 *       200: { description: OK }
 */
router.get('/', PosicionesController.listar);

/**
 * @openapi
 * /estrategias/ratio-spread:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Guarda una nueva posición (BORRADOR)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string }
 *               variante: { type: string }
 *               tipo: { type: string }
 *               k1: { type: number }
 *               k2: { type: number }
 *     responses:
 *       201: { description: Posición creada }
 */
router.post('/', PosicionesController.crear);

/**
 * @openapi
 * /estrategias/ratio-spread/{id}/ejecutar:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Envía la orden multi-leg a Alpaca
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Orden enviada }
 */
router.post('/:id/ejecutar', PosicionesController.ejecutar);

/**
 * @openapi
 * /estrategias/ratio-spread/{id}/seguimiento:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Consulta si la orden ya se llenó en Alpaca
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Seguimiento obtenido }
 */
router.get('/:id/seguimiento', PosicionesController.seguimiento);

// ... (Aquí van tus otros router.get('/:id'), put, delete, etc.) ...

export default router;
