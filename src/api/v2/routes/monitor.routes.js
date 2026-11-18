// ====================================================================================================
// ARCHIVO: routes/monitor.routes.js  →  RUTAS DE MONITOREO
// DIRECCIÓN BASE: /api/v2/monitor  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import { renderPrometheus, resumenUso } from '../../../middlewares/monitor.middleware.js';
import { OK } from '../../../middlewares/resp.handler.js';

const router = Router();

/**
 * @openapi
 * /monitor/metrics:
 *   get:
 *     tags: [Monitoreo]
 *     summary: Métricas en formato Prometheus
 *     responses:
 *       200:
 *         description: Texto plano con métricas
 */
// Prometheus (programa que vigila servidores) lee este texto: cuántas peticiones, cuánto tardan, cuántos errores.
//   "version=0.0.4" es la versión del formato de texto que Prometheus espera.
router.get('/metrics', (req, res) => {
    res.type('text/plain; version=0.0.4; charset=utf-8').send(renderPrometheus());
});

/**
 * @openapi
 * /monitor/uso:
 *   get:
 *     tags: [Monitoreo]
 *     summary: Analítica de uso por endpoint
 *     responses:
 *       200:
 *         description: Resumen de uso
 */
// Lo mismo pero en JSON y resumido por endpoint (cuál se usa más).
router.get('/uso', (req, res) => {
    res.status(200).json(OK('Analítica de uso.', resumenUso()));
});

export default router;
