// ====================================================================================================
// ARCHIVO: routes/underlyings.routes.js  →  RUTAS DE SUBYACENTES (EMPRESAS DEL SCREENER)
// DIRECCIÓN BASE: /api/v2/underlyings  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// ====================================================================================================
import { Router } from 'express';
import * as UnderlyingsController from '../controllers/underlyings.controller.js';
const router = Router();

// Lista las empresas guardadas (las que se sembraron con npm run sembrar:empresas).
router.get('/', UnderlyingsController.listar);

// Carga masiva ANTES de /:id para que no colisionen
router.post('/bulk', UnderlyingsController.crearVarios);

// CRUD normal por id.
router.get('/:id', UnderlyingsController.obtener);
router.post('/', UnderlyingsController.crear);
router.put('/:id', UnderlyingsController.actualizar);
router.delete('/:id', UnderlyingsController.eliminar);

export default router;
