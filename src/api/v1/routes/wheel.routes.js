import { Router } from 'express';
import * as WheelController from '../controllers/wheel.controller.js';

const router = Router();

// =====================================================================
// 1. CREAR EL PUT (Inicio del ciclo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel:
 *   post:
 *     tags: [The Wheel]
 *     summary: Crea una nueva posición de The Wheel (Put o Covered Call)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string, example: "AAPL" }
 *               tipo_operacion: { type: string, enum: [CASH_SECURED_PUT, COVERED_CALL], example: "CASH_SECURED_PUT" }
 *               strike: { type: number, example: 340 }
 *               fecha_vencimiento: { type: string, example: "2026-12-18" }
 *               prima_cobrada: { type: number, example: 1.42 }
 *               contratos: { type: number, example: 1 }
 *               fecha_apertura: { type: string, example: "2026-10-19" }
 *               ciclo_id: { type: string, example: "opcional_si_es_cubierta" }
 *     responses:
 *       201:
 *         description: Posición creada
 */
router.post('/', WheelController.crear);

// =====================================================================
// 2. ANALIZAR (Cálculo matemático previo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/analizar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Analiza una pata de The Wheel (CSP o Covered Call) sin guardar
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string, example: "AAPL" }
 *               tipo_operacion: { type: string, enum: [CASH_SECURED_PUT, COVERED_CALL], example: "CASH_SECURED_PUT" }
 *               strike: { type: number, example: 340 }
 *               fecha_vencimiento: { type: string, example: "2026-12-18" }
 *               prima_cobrada: { type: number, example: 1.42 }
 *               contratos: { type: number, example: 1 }
 *               precio_subyacente: { type: number, example: 345 }
 *               volatilidad: { type: number, example: 0.25 }
 *     responses:
 *       200:
 *         description: Análisis calculado
 */
router.post('/analizar', WheelController.analizar);

// =====================================================================
// 3. EJECUTAR (Enviar orden real a Alpaca)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/ejecutar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Envía la orden de la opción a Alpaca (Paper Trading)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID de la posición a ejecutar
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Orden enviada al broker
 */
router.post('/:id/ejecutar', WheelController.ejecutar);

// =====================================================================
// 4. AVANZAR (Simular Asignación o Expiración)
// =====================================================================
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
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accion: { type: string, enum: [ASIGNAR, EXPIRAR, EJERCER], example: "ASIGNAR" }
 *     responses:
 *       200:
 *         description: Ciclo avanzado correctamente
 *       400:
 *         description: Error de validación
 *       404:
 *         description: Posición no encontrada
 */
router.put('/:id/avanzar', WheelController.avanzar);

// =====================================================================
// 5. VER EL RESUMEN (P&L del ciclo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}/resumen:
 *   get:
 *     tags: [The Wheel]
 *     summary: Obtiene el resumen con P&L, primas totales y estado del ciclo
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         description: ID del ciclo (compartido entre Put, Acciones y Call)
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Resumen obtenido
 *       404:
 *         description: Ciclo no encontrado
 */
router.get('/ciclos/:ciclo_id/resumen', WheelController.resumen);

// =====================================================================
// 6. ESTADO EN VIVO (Ganancia o pérdida al instante)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}/vivo:
 *   get:
 *     tags: [The Wheel]
 *     summary: Te dice cuánto estás ganando o perdiendo en tiempo real
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Estado en vivo obtenido
 */
router.get('/ciclos/:ciclo_id/vivo', WheelController.estadoEnVivo);

// =====================================================================
// 7. LISTAR POSICIONES (Para ver el historial)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel:
 *   get:
 *     tags: [The Wheel]
 *     summary: Lista todas las posiciones de The Wheel
 *     responses:
 *       200:
 *         description: OK
 */
router.get('/', WheelController.listar);

export default router;