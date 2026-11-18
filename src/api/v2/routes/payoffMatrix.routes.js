import { Router } from 'express';
import * as MultipiernaController from '../controllers/multipierna.controller.js';
const router = Router();

// GET /payoff-matrix?piernas=...&precio_subyacente=100&T=0.25&...&eje=DIAS
router.get('/', MultipiernaController.getPayoffMatrix);
// POST /payoff-matrix  { piernas: [...], mercado: {...}, eje, puntos, columnas, cambios }
router.post('/', MultipiernaController.postPayoffMatrix);

export default router;
