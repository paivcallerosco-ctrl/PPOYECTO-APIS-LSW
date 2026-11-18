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
router.get('/v1', SystemController.getSummary);
router.get('/v2', SystemController.getSummary); // mismo resumen, con el nombre de la versión actual

export default router;
