// ====================================================================================================
// ARCHIVO: routes/coberturas.routes.js  →  RUTAS DE COBERTURAS (PROTECTIVE PUT Y COLLAR)
// DIRECCIÓN BASE: /api/v2/ (se monta en la raíz)  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as CoberturasController from '../controllers/coberturas.controller.js';

const router = Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     CuerpoProtectivePut:
 *       type: object
 *       required: [ticker, cantidad_acciones, vencimiento, strike_put]
 *       properties:
 *         ticker: { type: string, example: AAPL }
 *         cantidad_acciones: { type: integer, example: 100, description: "Múltiplo de 100 (1 contrato = 100 acciones)" }
 *         vencimiento: { type: string, format: date, example: "2026-12-18", description: Vencimiento real de la cadena }
 *         strike_put: { type: number, example: 320 }
 *         precio_compra: { type: number, example: 340, description: "Opcional: a cuánto compraste las acciones (por defecto, el precio de hoy)" }
 *     CuerpoCollar:
 *       allOf:
 *         - $ref: '#/components/schemas/CuerpoProtectivePut'
 *         - type: object
 *           required: [strike_call]
 *           properties:
 *             strike_call: { type: number, example: 370, description: Mayor que strike_put }
 */

/**
 * @openapi
 * /protective-put/analizar:
 *   post:
 *     tags: [Coberturas]
 *     summary: Analiza un Protective Put (comprar un put sobre tus acciones) — no guarda ni manda nada
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuerpoProtectivePut' }
 *     responses:
 *       200: { description: "Costo, piso, pérdida máxima, breakeven y avisos" }
 *       400: { description: "Datos inválidos (por ejemplo, cantidad_acciones que no es múltiplo de 100)" }
 *       404: { description: No existe ese contrato en la cadena }
 *       422: { description: "El contrato no tiene cotización (¿mercado cerrado?)" }
 *       503: { description: Faltan las llaves de Alpaca }
 * /protective-put:
 *   post:
 *     tags: [Coberturas]
 *     summary: Guarda un Protective Put en BORRADOR con su análisis (NO manda la orden)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuerpoProtectivePut' }
 *     responses:
 *       201: { description: "Cobertura en BORRADOR; mándala con POST /coberturas/{id}/ejecutar" }
 *       400: { description: Datos inválidos }
 * /collar-spread/analizar:
 *   post:
 *     tags: [Coberturas]
 *     summary: Analiza un Collar (comprar put + vender call sobre tus acciones) — no guarda ni manda nada
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuerpoCollar' }
 *     responses:
 *       200: { description: "Costo neto, piso, techo, pérdida y ganancia máximas" }
 *       400: { description: "Datos inválidos (strike_call debe ser mayor que strike_put)" }
 * /collar-spread:
 *   post:
 *     tags: [Coberturas]
 *     summary: Guarda un Collar en BORRADOR con su análisis (NO manda la orden)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuerpoCollar' }
 *     responses:
 *       201: { description: "Cobertura en BORRADOR" }
 */
// analizar(TIPO) y crear(TIPO) son "fábricas": regresan un controlador ya configurado para ese tipo.
//   Así PROTECTIVE_PUT y COLLAR comparten el mismo código y solo cambia la etiqueta.
//   /analizar = solo calcula (no guarda); sin /analizar = guarda la cobertura en BORRADOR.
router.post('/protective-put/analizar', CoberturasController.analizar('PROTECTIVE_PUT'));
router.post('/protective-put', CoberturasController.crear('PROTECTIVE_PUT'));
router.post('/collar-spread/analizar', CoberturasController.analizar('COLLAR'));
router.post('/collar-spread', CoberturasController.crear('COLLAR'));

/**
 * @openapi
 * /coberturas:
 *   get:
 *     tags: [Coberturas]
 *     summary: Lista las coberturas guardadas (paginado)
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string } }
 *       - { in: query, name: tipo, schema: { type: string, enum: [PROTECTIVE_PUT, COLLAR] } }
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ENVIADA, ABIERTA, CANCELADA] } }
 *       - { in: query, name: limite, schema: { type: integer, default: 50 } }
 *       - { in: query, name: pagina, schema: { type: integer, default: 1 } }
 *     responses:
 *       200: { description: "{ total, pagina, limite, items }" }
 * /coberturas/{id}:
 *   get:
 *     tags: [Coberturas]
 *     summary: Obtiene una cobertura
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Cobertura }
 *       404: { description: No existe }
 *   delete:
 *     tags: [Coberturas]
 *     summary: Borra una cobertura en BORRADOR o CANCELADA
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Eliminada }
 *       409: { description: Tiene una orden viva en Alpaca }
 * /coberturas/{id}/ejecutar:
 *   post:
 *     tags: [Coberturas]
 *     summary: Manda la cobertura a Alpaca con una orden LÍMITE (put sencillo o mleg put+call)
 *     description: >
 *       Vuelve a cotizar, revisa que tengas las acciones en Alpaca y que alcance el dinero. Nunca manda dos órdenes:
 *       la segunda petición simultánea recibe 409 y la orden lleva client_order_id = cobertura-{id}-abrir.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_limite: { oneOf: [{ type: number }, { type: string, enum: [MID, ASK] }], example: MID }
 *     responses:
 *       200: { description: Orden enviada }
 *       409: { description: "No está en BORRADOR u otra solicitud la está mandando" }
 *       422: { description: "No tienes las acciones, no alcanza el dinero o no hay cotización" }
 * /coberturas/{id}/seguimiento:
 *   get:
 *     tags: [Coberturas]
 *     summary: Consulta la orden en Alpaca (ENVIADA → ABIERTA o CANCELADA)
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Estado de la orden }
 *       400: { description: No tiene orden enviada }
 */
// Ciclo de vida: listar, ver una, borrar, ejecutar (manda la orden al broker) y seguimiento (P/L actual).
router.get('/coberturas', CoberturasController.listar);
router.get('/coberturas/:id', CoberturasController.obtener);
router.delete('/coberturas/:id', CoberturasController.eliminar);
router.post('/coberturas/:id/ejecutar', CoberturasController.ejecutar);
router.get('/coberturas/:id/seguimiento', CoberturasController.seguimiento);

export default router;
