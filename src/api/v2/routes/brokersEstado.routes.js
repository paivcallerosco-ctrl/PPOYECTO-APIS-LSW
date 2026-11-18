// ====================================================================================================
// ARCHIVO: routes/brokersEstado.routes.js  →  RUTAS DE ESTADO DE LOS BROKERS
// DIRECCIÓN BASE: /api/v2/brokers  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as BrokersController from '../controllers/brokersEstado.controller.js';

const router = Router();

/**
 * @openapi
 * /brokers:
 *   get:
 *     tags: [Broker]
 *     summary: Brokers que puede usar la API y si están configurados (para el selector de la PWA)
 *     description: >
 *       Solo revisa el .env; no llama a ningún broker ni regresa llaves. Para usar uno, manda la cabecera
 *       x-broker (alpaca | webull | ibkr). Sin cabecera se usa Alpaca.
 *     responses:
 *       200:
 *         description: "{ actual, brokers: [{ id, nombre, configurado, modo, falta }] }"
 */
// Lista los brokers (alpaca, webull, ibkr) y si tienen sus llaves configuradas; lo usa el selector de broker de la PWA.
router.get('/', BrokersController.getBrokers);

export default router;
