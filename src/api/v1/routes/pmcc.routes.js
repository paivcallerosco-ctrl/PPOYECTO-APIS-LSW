import { Router } from 'express';
import * as PMCCController from '../controllers/pmcc.controller.js';
const router = Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     PMCCInput:
 *       type: object
 *       required: [ticker, precio_subyacente, k_leaps, k_short, fecha_leaps, fecha_short]
 *       properties:
 *         ticker:            { type: string, example: AAPL }
 *         precio_subyacente: { type: number, example: 343.39 }
 *         k_leaps:           { type: number, example: 220, description: Strike de la LEAPS comprada (debe ser menor que k_short) }
 *         k_short:           { type: number, example: 360, description: Strike de la CALL vendida }
 *         fecha_leaps:       { type: string, format: date, example: "2027-12-17", description: Vencimiento de la LEAPS (posterior al de la pata corta) }
 *         fecha_short:       { type: string, format: date, example: "2026-11-20" }
 *         prima_leaps:       { type: number, example: 142.00, description: Prima de mercado de la LEAPS (si se omite se usa el modelo) }
 *         prima_short:       { type: number, example: 5.02, description: Prima de mercado de la CALL corta (si se omite se usa el modelo) }
 *         volatilidad:       { type: number, example: 0.27, description: Por defecto 0.30 }
 *         tasa_libre_riesgo: { type: number, example: 0.05, description: Por defecto 0.05 }
 *     PMCCError:
 *       type: object
 *       properties:
 *         message: { type: string }
 *         success: { type: boolean, example: false }
 *         fail:    { type: boolean, example: true }
 */

/**
 * @openapi
 * /estrategias/pmcc/analizar:
 *   post:
 *     tags: [PMCC]
 *     summary: Analiza una PMCC (Poor Man's Covered Call) sin guardar
 *     description: >
 *       Compra una CALL LEAPS (ITM) y vende una CALL de corto plazo. Calcula débito neto,
 *       breakeven, ganancia/pérdida máxima y griegas. Regla de validación: el ancho entre
 *       strikes (k_short - k_leaps) debe ser mayor que el débito neto.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/PMCCInput'
 *     responses:
 *       200:
 *         description: Análisis calculado (incluye debito_neto, ancho_strikes y margen_ancho_debito)
 *       400:
 *         description: Datos inválidos (faltan campos, fechas incorrectas o k_leaps >= k_short)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Estructura inválida, el ancho entre strikes no supera el débito neto
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/analizar', PMCCController.analizar);

/**
 * @openapi
 * /estrategias/pmcc:
 *   post:
 *     tags: [PMCC]
 *     summary: Guarda una PMCC en BORRADOR
 *     description: Aplica las mismas validaciones que /analizar y genera los símbolos OCC de cada pierna.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/PMCCInput'
 *     responses:
 *       201:
 *         description: PMCC creada en estado BORRADOR
 *       400:
 *         description: Datos inválidos
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Estructura inválida, el ancho entre strikes no supera el débito neto
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/', PMCCController.crear);

/**
 * @openapi
 * /estrategias/pmcc/{id}/ejecutar:
 *   post:
 *     tags: [PMCC]
 *     summary: Envía la PMCC a Alpaca como orden multi-pierna límite
 *     description: >
 *       Solo funciona si la posición está en BORRADOR. Envía una orden mleg de tipo limit
 *       con limit_price igual al débito neto. Al enviarla, la posición pasa a ENVIADA.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: _id de la PMCC devuelto al guardar
 *         example: 6ad6cc0b1970762a6fd4da11
 *     responses:
 *       200:
 *         description: Orden enviada (devuelve estado y orden_id de Alpaca)
 *       400:
 *         description: _id inválido, piernas sin símbolo OCC o débito no calculable
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       404:
 *         description: Posición PMCC no encontrada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       409:
 *         description: La posición no está en BORRADOR
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/:id/ejecutar', PMCCController.ejecutar);

/**
 * @openapi
 * /estrategias/pmcc/{id}/seguimiento:
 *   get:
 *     tags: [PMCC]
 *     summary: Consulta el estado de la orden en Alpaca
 *     description: Si la orden está filled, la posición pasa a ABIERTA y se guarda el precio de ejecución.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: _id de la PMCC
 *         example: 6ad6cc0b1970762a6fd4da11
 *     responses:
 *       200:
 *         description: Estado de la posición y orden de Alpaca
 *       400:
 *         description: _id inválido o no hay orden enviada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       404:
 *         description: Posición PMCC no encontrada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.get('/:id/seguimiento', PMCCController.seguimiento);

export default router;