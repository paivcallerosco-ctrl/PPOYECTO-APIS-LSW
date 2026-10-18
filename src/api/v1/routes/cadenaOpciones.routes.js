//Options
import { Router } from 'express';
import * as CadenaOpcionesController from '../controllers/cadenaOpciones.controller';
const router = Router();

// GET
router.get('/', CadenaOpcionesController.getCadenasList);
router.get('/:id', CadenaOpcionesController.getCadenaItem);

// POST
router.post('/', CadenaOpcionesController.createCadena);

export default router;