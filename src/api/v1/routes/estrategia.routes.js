import { Router } from 'express';
import * as EstrategiaController from '../controllers/estrategia.controller.js';
const router = Router();

// GET
router.get('/', EstrategiaController.getEstrategiasList);
router.get('/:id', EstrategiaController.getEstrategiaItem);

// POST
router.post('/', EstrategiaController.createEstrategia);

export default router;