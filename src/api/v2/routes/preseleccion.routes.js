// ====================================================================================================
// ARCHIVO: routes/preseleccion.routes.js  →  RUTAS DE PRESELECCIÓN
// DIRECCIÓN BASE: /api/v2/analisis/preseleccion  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as PreseleccionController from '../controllers/preseleccion.controller.js';

const router = Router();

// GET /api/v2/analisis/preseleccion
// Top N acciones: junta momentum (5 y 20 días), liquidez (volumen en dólares 20 días) y volatilidad (ATR% 20 días) por percentil.
router.get('/', PreseleccionController.getPreseleccion);

export default router;
