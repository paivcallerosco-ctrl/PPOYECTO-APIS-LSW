// ====================================================================================================
// ARCHIVO: routes/orders.routes.js  →  RUTAS DE ÓRDENES DEL BROKER
// DIRECCIÓN BASE: /api/v2/orders  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// Consulta y cancela órdenes que ya están en el broker (Alpaca paper por defecto).
// ====================================================================================================
import { Router } from 'express';
import * as OrdersController from '../controllers/orders.controller.js';
const router = Router();

// GET /api/v2/orders?broker=alpaca&status=all&after=2026-01-01&until=2026-12-31
router.get('/', OrdersController.listarOrdenes);

// GET /api/v2/orders/:id
router.get('/:id', OrdersController.getOrden);

// DELETE /api/v2/orders/:id
router.delete('/:id', OrdersController.cancelarOrden);

export default router;
