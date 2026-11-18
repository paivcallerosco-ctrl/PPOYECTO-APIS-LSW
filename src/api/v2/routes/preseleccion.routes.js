import { Router } from 'express';
import * as PreseleccionController from '../controllers/preseleccion.controller.js';

const router = Router();

// GET /api/v2/analisis/preseleccion
router.get('/', PreseleccionController.getPreseleccion);

export default router;
