import { Router } from 'express';
import * as MultipiernaController from '../controllers/multipierna.controller.js';
const router = Router();

// GET /metrics?piernas=VENTA:CALL:100:1,COMPRA:CALL:110:2&precio_subyacente=100&T=0.25&...
router.get('/', MultipiernaController.getMetrics);
// POST /metrics  { piernas: [...], mercado: {...} }
router.post('/', MultipiernaController.postMetrics);

export default router;
