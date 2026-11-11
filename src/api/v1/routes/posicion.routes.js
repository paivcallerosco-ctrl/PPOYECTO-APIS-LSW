import { Router } from 'express';
import * as PosicionController from '../controllers/posicion.controller.js';
const router = Router();

// Solo lectura: vista general de todas las posiciones guardadas.
// Para CREAR posiciones de The Wheel usa POST /estrategias/wheel (aplica las reglas del ciclo, del broker y del capital).
router.get('/', PosicionController.getPosicionesList);
router.get('/:id', PosicionController.getPosicionItem);

export default router;