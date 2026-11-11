import { Router } from 'express';
import * as CadenaOpcionesController from '../controllers/cadenaOpciones.controller.js';
import * as CadenaVivoController from '../controllers/cadenaVivo.controller.js';
const router = Router();

/**
 * @openapi
 * /cadenas-opciones/{ticker}/vivo:
 *   get:
 *     tags: [Cadenas]
 *     summary: Cadena de opciones en vivo del broker (griegas e IV de Alpaca + valuación F0)
 *     description: >
 *       Pide la cadena real a Alpaca y, para cada contrato, agrega bid/ask, prima media, griegas e IV del broker
 *       y la valuación Black-Scholes del motor F0 para comparar. No guarda nada. Reemplaza a
 *       GET /estrategias/ratio-spread/cadena/{ticker}, que queda como alias obsoleto.
 *     parameters:
 *       - { in: path, name: ticker, required: true, schema: { type: string }, example: AAPL }
 *       - { in: query, name: vencimiento, schema: { type: string, format: date }, example: '2026-12-18' }
 *       - { in: query, name: tipo, schema: { type: string, enum: [CALL, PUT] } }
 *       - { in: query, name: broker, schema: { type: string, default: alpaca } }
 *     responses:
 *       200: { description: "{ ticker, broker, precio_spot, total, contratos }" }
 *       400: { description: ticker inválido o broker no soportado }
 *       502: { description: Alpaca no respondió }
 */
router.get('/:ticker/vivo', CadenaVivoController.getCadenaVivo);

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