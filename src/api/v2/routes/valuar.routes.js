// ====================================================================================================
// ARCHIVO: routes/valuar.routes.js  →  RUTAS DE VALUAR UNA OPCIÓN
// DIRECCIÓN BASE: /api/v2/quant/valuar  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as ValuarController from '../controllers/valuar.controller.js';
const router = Router();

// Recibe S, K, T, r, σ y el modelo (Black-Scholes, binomial CRR...) y regresa precio teórico y griegas.
router.post('/', ValuarController.valuar);

export default router;
