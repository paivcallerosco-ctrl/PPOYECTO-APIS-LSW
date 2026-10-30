import { Router } from 'express';
import * as LegsController from '../controllers/legs.controller.js';
const router = Router();

// GET /legs?posicion_id=...
router.get('/', LegsController.getLegsList);
router.get('/:id', LegsController.getLegItem);

// POST /legs   { posicion_id, accion, tipo, strike, cantidad, ... }
router.post('/', LegsController.createLeg);

// PUT /legs/:id   (id de la pierna)
router.put('/:id', LegsController.updateLeg);

// DELETE /legs/:id
router.delete('/:id', LegsController.deleteLeg);

export default router;
