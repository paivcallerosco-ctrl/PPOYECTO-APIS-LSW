// ====================================================================================================
// ARCHIVO: routes/estrategia.routes.js  →  RUTAS DE ESTRATEGIAS (CATÁLOGO)
// DIRECCIÓN BASE: /api/v2/estrategias  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as EstrategiaController from '../controllers/estrategia.controller.js';
const router = Router();

/**
 * @openapi
 * /estrategias:
 *   get:
 *     tags: [Estrategias]
 *     summary: Lista todas las estrategias
 *     responses:
 *       200: { description: OK }
 */
// CRUD del catálogo de estrategias. Las estrategias "de verdad" (wheel, pmcc...) tienen sus propias rutas más específicas.
router.get('/', EstrategiaController.getEstrategiasList);

/**
 * @openapi
 * /estrategias/{id}:
 *   get:
 *     tags: [Estrategias]
 *     summary: Obtiene una estrategia por ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.get('/:id', EstrategiaController.getEstrategiaItem);

/**
 * @openapi
 * /estrategias:
 *   post:
 *     tags: [Estrategias]
 *     summary: Crea una estrategia
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               nombre: { type: string }
 *               tipo: { type: string }
 *               direccion: { type: string }
 *     responses:
 *       201: { description: Creada }
 */
router.post('/', EstrategiaController.createEstrategia);

/**
 * @openapi
 * /estrategias/{id}:
 *   put:
 *     tags: [Estrategias]
 *     summary: Actualiza una estrategia
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', EstrategiaController.updateEstrategia);

/**
 * @openapi
 * /estrategias/{id}:
 *   delete:
 *     tags: [Estrategias]
 *     summary: Elimina una estrategia
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.delete('/:id', EstrategiaController.deleteEstrategia);

export default router;
