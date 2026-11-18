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
