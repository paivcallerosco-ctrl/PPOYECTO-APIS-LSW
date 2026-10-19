import { Router } from 'express';
import * as WheelController from '../controllers/wheel.controller.js';

const router = Router();

/**
 * @openapi
 * /estrategias/wheel/analizar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Analiza una pata de The Wheel (CSP o Covered Call)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string }
 *               tipo_operacion: { type: string, enum: [CASH_SECURED_PUT, COVERED_CALL] }
 *               strike: { type: number }
 *               fecha_vencimiento: { type: string }
 *               prima_cobrada: { type: number }
 *               contratos: { type: number }
 *               precio_subyacente: { type: number }
 *               volatilidad: { type: number }
 *     responses:
 *       200: { description: Análisis calculado }
 */
router.post('/analizar', WheelController.analizar);

/**
 * @openapi
 * /estrategias/wheel:
 *   post:
 *     tags: [The Wheel]
 *     summary: Guarda una nueva posición de The Wheel
 *     responses:
 *       201: { description: Posición creada }
 *   get:
 *     tags: [The Wheel]
 *     summary: Lista todas las posiciones de The Wheel
 *     responses:
 *       200: { description: OK }
 */
router.post('/', WheelController.crear);
router.get('/', WheelController.listar);

/**
 * @openapi
 * /estrategias/wheel/{id}/avanzar:
 *   put:
 *     tags: [The Wheel]
 *     summary: Avanza el estado (CSP asignado a Acciones, o CC cerrado)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Ciclo avanzado }
 */
router.put('/:id/avanzar', WheelController.avanzar);

export default router;