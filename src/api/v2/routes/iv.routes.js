// ====================================================================================================
// ARCHIVO: routes/iv.routes.js  →  RUTAS DE VOLATILIDAD IMPLÍCITA
// DIRECCIÓN BASE: /api/v2/quant/iv  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as IvController from '../controllers/iv.controller.js';
const router = Router();

// Recibe el precio de una opción y despeja la IV (la volatilidad que hace que Black-Scholes dé ese precio).
router.post('/', IvController.calcularIV);

export default router;
