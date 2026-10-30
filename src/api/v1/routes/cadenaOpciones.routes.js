import { Router } from 'express';
import * as CadenaOpcionesController from '../controllers/cadenaOpciones.controller.js';
const router = Router();

/**
 * @openapi
 * /cadenas-opciones:
 *   get:
 *     tags: [Cadenas]
 *     summary: Lista todas las cadenas de opciones
 *     responses:
 *       200: { description: OK }
 */
router.get('/', CadenaOpcionesController.getCadenasList);

/**
 * @openapi
 * /cadenas-opciones/{id}:
 *   get:
 *     tags: [Cadenas]
 *     summary: Obtiene una cadena por ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.get('/:id', CadenaOpcionesController.getCadenaItem);

/**
 * @openapi
 * /cadenas-opciones:
 *   post:
 *     tags: [Cadenas]
 *     summary: Crea una cadena de opciones
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               activo_subyacente: { type: object }
 *               fecha_consulta: { type: string, format: date-time }
 *               contratos: { type: array, items: { type: object } }
 *     responses:
 *       201: { description: Creada }
 */
router.post('/', CadenaOpcionesController.createCadena);

/**
 * @openapi
 * /cadenas-opciones/{id}:
 *   put:
 *     tags: [Cadenas]
 *     summary: Reemplaza una cadena completa
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', CadenaOpcionesController.updateCadena);

/**
 * @openapi
 * /cadenas-opciones/{id}:
 *   delete:
 *     tags: [Cadenas]
 *     summary: Elimina una cadena
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 */
router.delete('/:id', CadenaOpcionesController.deleteCadena);

export default router;
