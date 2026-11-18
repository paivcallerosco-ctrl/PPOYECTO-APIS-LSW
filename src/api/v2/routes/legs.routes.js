// ====================================================================================================
// ARCHIVO: routes/legs.routes.js  →  RUTAS DE PIERNAS (LEGS)
// DIRECCIÓN BASE: /api/v2/legs  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// Una "pierna" = un contrato dentro de una posición (ej. el put vendido del Wheel).
// ====================================================================================================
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
