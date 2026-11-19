// ====================================================================================================
// ARCHIVO: routes/cadenaOpciones.routes.js  →  RUTAS DE CADENAS DE OPCIONES
// DIRECCIÓN BASE: /api/v2/cadenas-opciones  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// ====================================================================================================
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
 *       y la valuación Black-Scholes del motor F0 para comparar. No guarda nada. Reemplazó a
 *       GET /estrategias/ratio-spread/cadena/{ticker}, que ya se quitó.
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
// /:ticker/vivo va primero: cadena en vivo desde el broker (no de la base). Si fuera después, /:id la "taparía".
router.get('/:ticker/vivo', CadenaVivoController.getCadenaVivo);

/**
 * @openapi
 * /cadenas-opciones/{ticker}/vencimientos:
 *   get:
 *     tags: [Cadenas]
 *     summary: Todas las fechas de vencimiento reales que Alpaca lista para el ticker (semanales, mensuales y trimestrales)
 *     description: >
 *       Lo usa el panel operativo de la PWA para armar el contrato con cualquier vencimiento real. Cada fecha trae los
 *       días que faltan, su tipo y cuántas calls tiene listadas. La cadena de una fecha se pide con /{ticker}/vivo.
 *       Caché de 1 hora por ticker. No guarda nada.
 *     parameters:
 *       - { in: path, name: ticker, required: true, schema: { type: string }, example: AAPL }
 *       - { in: query, name: dias, schema: { type: integer, default: 365, minimum: 1, maximum: 365 }, description: "Ventana de hoy a hoy + dias (máximo 1 año: un contrato dura como mucho 365 días)" }
 *     responses:
 *       200: { description: "{ ticker, desde, hasta, total, vencimientos: [{ fecha, dias, tipo: SEMANAL|MENSUAL|TRIMESTRAL, contratos }] }" }
 *       400: { description: ticker o dias inválidos }
 *       404: { description: Alpaca no tiene opciones listadas en esa ventana }
 *       502: { description: Alpaca no respondió }
 */
// Lista de vencimientos reales (también antes de /:id por la misma razón)
router.get('/:ticker/vencimientos', CadenaVivoController.getVencimientos);

/**
 * @openapi
 * /cadenas-opciones:
 *   get:
 *     tags: [Cadenas]
 *     summary: Lista todas las cadenas de opciones
 *     responses:
 *       200: { description: OK }
 */
// De aquí para abajo: CRUD de cadenas GUARDADAS en Mongo (listar, una, crear, actualizar, borrar).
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
