import { Router } from 'express';
import * as GammaController from '../controllers/gammaScalping.controller.js';

const router = Router();

/**
 * @openapi
 * /estrategias/gamma-scalping/analizar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Analiza una posición de Gamma Scalping sin guardar
 *     responses:
 *       200: { description: OK }
 */
router.post('/analizar', GammaController.analizar);

/**
 * @openapi
 * /estrategias/gamma-scalping:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Guarda una posición de Gamma Scalping
 *     responses:
 *       201: { description: Creada }
 */
router.post('/', GammaController.crear);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/ajustar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Registra un ajuste de Delta (compra/venta de acciones)
 *     responses:
 *       200: { description: OK }
 */
router.post('/:id/ajustar', GammaController.ajustar);

export default router;
