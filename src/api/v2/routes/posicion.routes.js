// ====================================================================================================
// ARCHIVO: routes/posicion.routes.js  →  RUTAS DE POSICIONES (SOLO LECTURA)
// DIRECCIÓN BASE: /api/v2/posiciones  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as PosicionController from '../controllers/posicion.controller.js';
const router = Router();

// Solo lectura: vista general de todas las posiciones guardadas.
// Para CREAR posiciones de The Wheel usa POST /estrategias/wheel (aplica las reglas del ciclo, del broker y del capital).
router.get('/', PosicionController.getPosicionesList);
router.get('/:id', PosicionController.getPosicionItem);

export default router;