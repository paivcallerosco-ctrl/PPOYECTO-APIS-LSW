import { Router } from 'express';
import * as ResultadosController from '../controllers/resultadosValuacion.controller.js';
const router = Router();

// GET
router.get('/', ResultadosController.getResultadosList);
router.get('/:id', ResultadosController.getResultadoItem);

// POST
router.post('/', ResultadosController.createResultado);

export default router;