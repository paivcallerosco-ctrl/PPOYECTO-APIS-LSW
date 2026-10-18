import { Router } from 'express';
import * as EstrategiaController from '../controllers/estrategia.controller.js';
const router = Router();

// GET
router.get('/', EstrategiaController.getEstrategiasList);
router.get('/:id', EstrategiaController.getEstrategiaItem);

// POST
router.post('/', EstrategiaController.createEstrategia);

// PUT
router.put('/:id', EstrategiaController.updateEstrategia);

// DELETE
router.delete('/:id', EstrategiaController.deleteEstrategia);

export default router;