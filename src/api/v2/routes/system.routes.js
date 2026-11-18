// ====================================================================================================
// ARCHIVO: routes/system.routes.js  →  RUTAS DE SISTEMA (CONTRATO OPENAPI)
// DIRECCIÓN BASE: /api/v2/sp  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
//Las rutas para el punto 8.2 y 8.3.

import { Router } from 'express';
import * as SystemController from '../controllers/system.controller.js';

const router = Router();

/**
 * @openapi
 * /sp/json:
 *   get:
 *     tags: [Sistema]
 *     summary: Obtiene el contrato OpenAPI en formato JSON
 *     responses:
 *       200:
 *         description: JSON de Swagger
 */
router.get('/json', SystemController.getJson);

/**
 * @openapi
 * /sp/v1:
 *   get:
 *     tags: [Sistema]
 *     summary: Resumen del servicio (versión, entorno, rutas, estado)
 *     responses:
 *       200:
 *         description: Resumen del sistema
 */
// /v1 y /v2 dan el mismo resumen; solo cambia el nombre de la versión.
router.get('/v1', SystemController.getSummary);
router.get('/v2', SystemController.getSummary); // mismo resumen, con el nombre de la versión actual

export default router;
