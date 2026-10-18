//Options
import { Router } from 'express';
import * as CadenaOpcionesController from '../controllers/cadenaOpciones.controller.js';
const router = Router();

// GET
router.get('/', CadenaOpcionesController.getCadenasList);
router.get('/:id', CadenaOpcionesController.getCadenaItem);

// POST
router.post('/', CadenaOpcionesController.createCadena);

// PUT
router.put('/:id', CadenaOpcionesController.updateCadena);

// DELETE
router.delete('/:id', CadenaOpcionesController.deleteCadena);

export default router;