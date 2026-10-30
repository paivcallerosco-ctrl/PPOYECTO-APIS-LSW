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
 *               ticker: 
 *                 type: string
 *                 example: "AAPL"
 *               tipo_operacion: 
 *                 type: string
 *                 enum: [CASH_SECURED_PUT, COVERED_CALL]
 *                 example: "CASH_SECURED_PUT"
 *               strike: 
 *                 type: number
 *                 example: 340
 *               fecha_vencimiento: 
 *                 type: string
 *                 example: "2026-12-18"
 *               prima_cobrada: 
 *                 type: number
 *                 example: 1.42
 *               contratos: 
 *                 type: number
 *                 example: 1
 *               precio_subyacente: 
 *                 type: number
 *                 example: 345
 *               volatilidad: 
 *                 type: number
 *                 example: 0.25
 *     responses:
 *       200:
 *         description: Análisis calculado
 */
router.post('/analizar', WheelController.analizar);

/**
 * @openapi
 * /estrategias/wheel:
 *   post:
 *     tags: [The Wheel]
 *     summary: Guarda una nueva posición de The Wheel
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: 
 *                 type: string
 *                 example: "AAPL"
 *               tipo_operacion: 
 *                 type: string
 *                 enum: [CASH_SECURED_PUT, COVERED_CALL]
 *                 example: "CASH_SECURED_PUT"
 *               strike: 
 *                 type: number
 *                 example: 340
 *               fecha_vencimiento: 
 *                 type: string
 *                 example: "2026-12-18"
 *               prima_cobrada: 
 *                 type: number
 *                 example: 1.42
 *               contratos: 
 *                 type: number
 *                 example: 1
 *               fecha_apertura: 
 *                 type: string
 *                 example: "2026-10-19"
 *     responses:
 *       201:
 *         description: Posición creada
 *   get:
 *     tags: [The Wheel]
 *     summary: Lista todas las posiciones de The Wheel
 *     responses:
 *       200:
 *         description: OK
 */
router.post('/', WheelController.crear);
router.get('/', WheelController.listar);

/**
 * @openapi
 * /estrategias/wheel/{id}/avanzar:
 *   put:
 *     tags: [The Wheel]
 *     summary: Avanza el estado de una posición (Asignar, Expirar o Ejercer)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID de la posición a avanzar
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accion: 
 *                 type: string
 *                 enum: [ASIGNAR, EXPIRAR, EJERCER]
 *                 example: "ASIGNAR"
 *     responses:
 *       200:
 *         description: Ciclo avanzado correctamente
 *       400:
 *         description: Error de validación (ej. acción incorrecta o posición ya cerrada)
 *       404:
 *         description: Posición no encontrada
 */
router.put('/:id/avanzar', WheelController.avanzar);

/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}/resumen:
 *   get:
 *     tags: [The Wheel]
 *     summary: Obtiene el resumen con P&L, primas totales y estado de un ciclo completo
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         description: ID del ciclo (compartido entre Put, Acciones y Call)
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Resumen del ciclo obtenido
 *       404:
 *         description: Ciclo no encontrado
 */
router.get('/ciclos/:ciclo_id/resumen', WheelController.resumen);

export default router;
