import { Router } from 'express';
import * as PosicionController from '../controllers/posicion.controller.js';
const router = Router();

// GET
router.get('/', PosicionController.getPosicionesList);
router.get('/:id', PosicionController.getPosicionItem);

// POST
router.post('/', PosicionController.createPosicion);

export default router;
