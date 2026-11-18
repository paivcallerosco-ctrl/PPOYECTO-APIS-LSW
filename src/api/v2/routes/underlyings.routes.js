import { Router } from 'express';
import * as UnderlyingsController from '../controllers/underlyings.controller.js';
const router = Router();

router.get('/', UnderlyingsController.listar);

// Carga masiva ANTES de /:id para que no colisionen
router.post('/bulk', UnderlyingsController.crearVarios);

router.get('/:id', UnderlyingsController.obtener);
router.post('/', UnderlyingsController.crear);
router.put('/:id', UnderlyingsController.actualizar);
router.delete('/:id', UnderlyingsController.eliminar);

export default router;
