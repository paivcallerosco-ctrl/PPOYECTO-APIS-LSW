import { Router } from 'express';
import * as PMCCController from '../controllers/pmcc.controller.js';
const router = Router();

/**
 * @openapi
 * /estrategias/pmcc/analizar:
 *   post:
 *     tags: [PMCC]
 *     summary: Analiza una PMCC (Poor Man's Covered Call) sin guardar
 *     responses:
 *       200: { description: OK }
 */
router.post('/analizar', PMCCController.analizar);

/**
 * @openapi
 * /estrategias/pmcc:
 *   post:
 *     tags: [PMCC]
 *     summary: Guarda una PMCC en BORRADOR
 *     responses:
 *       201: { description: Creada }
 */
router.post('/', PMCCController.crear);

/**
 * @openapi
 * /estrategias/pmcc/{id}/ejecutar:
 *   post:
 *     tags: [PMCC]
 *     summary: Envía la PMCC a Alpaca
 *     responses:
 *       200: { description: OK }
 */
router.post('/:id/ejecutar', PMCCController.ejecutar);

/**
 * @openapi
 * /estrategias/pmcc/{id}/seguimiento:
 *   get:
 *     tags: [PMCC]
 *     summary: Consulta el estado de la orden
 *     responses:
 *       200: { description: OK }
 */
router.get('/:id/seguimiento', PMCCController.seguimiento);

export default router;