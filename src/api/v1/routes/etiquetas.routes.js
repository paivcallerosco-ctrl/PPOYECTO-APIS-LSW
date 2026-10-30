import { Router } from 'express';
import * as EtiquetasController from '../controllers/etiquetas.controller.js';
const router = Router();

router.get('/', EtiquetasController.listar);

// /clave/:clave ANTES de /:id
router.get('/clave/:clave', EtiquetasController.obtenerPorClave);

router.get('/:id', EtiquetasController.obtener);
router.post('/', EtiquetasController.crear);
router.put('/:id', EtiquetasController.actualizar);
router.delete('/:id', EtiquetasController.eliminar);

export default router;
