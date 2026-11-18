// ====================================================================================================
// ARCHIVO: routes/health.routes.js  →  RUTAS DE SALUD DEL SERVIDOR
// DIRECCIÓN BASE: /api/v2/health  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as HealthController from '../controllers/health.controller.js';
const router = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     tags:
 *       - Salud
 *     summary: Estado del servidor y de sus servicios
 *     description: >
 *       Informa si MongoDB está conectado y si Supabase tiene configuración (sin consultarlo).
 *       Que Supabase esté sin configurar se informa, pero no cambia el código de respuesta.
 *     responses:
 *       200:
 *         description: Todo en funcionamiento (status "ok", MongoDB conectado).
 *         content:
 *           application/json:
 *             example:
 *               message: Servicio en funcionamiento.
 *               data:
 *                 status: ok
 *                 uptime: 42
 *                 timestamp: '2026-10-18T17:00:00.000Z'
 *                 servicios:
 *                   mongodb: conectado
 *                   supabase: configurado
 *               success: true
 *               fail: false
 *       503:
 *         description: Servicio degradado (status "degradado", MongoDB desconectado).
 *         content:
 *           application/json:
 *             example:
 *               message: 'Servicio degradado: MongoDB no está conectado.'
 *               data:
 *                 status: degradado
 *                 uptime: 42
 *                 timestamp: '2026-10-18T17:00:00.000Z'
 *                 servicios:
 *                   mongodb: desconectado
 *                   supabase: sin configurar
 *               success: false
 *               fail: true
 */
// Estado del servidor y de sus servicios (bases, broker). Sirve para saber rápido si algo está caído.
router.get('/', HealthController.getHealth);

export default router;
