import { Router } from 'express';
import * as RatioSpreadController from '../controllers/ratioSpread.controller.js';
const router = Router();

// POST /estrategias/ratio-spread/analizar
router.post('/analizar', RatioSpreadController.analizar);

export default router;