// ====================================================================================================
// ARCHIVO: routes/account.routes.js  →  RUTAS DE CUENTA DEL BROKER
// DIRECCIÓN BASE: /api/v2/account  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as AccountController from '../controllers/account.controller.js';
const router = Router();

// GET /api/v2/account?broker=alpaca
// Devuelve saldo, poder de compra y valor de la cuenta del broker (Alpaca paper por defecto).
router.get('/', AccountController.getCuenta);

export default router;
