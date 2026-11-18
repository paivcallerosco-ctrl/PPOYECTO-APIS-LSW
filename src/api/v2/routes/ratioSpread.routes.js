// ====================================================================================================
// ARCHIVO: routes/ratioSpread.routes.js  →  RUTAS DE RATIO SPREAD Y BACKSPREAD
// DIRECCIÓN BASE: /api/v2/estrategias/ratio-spread  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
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
import * as RatioSpreadController from '../controllers/ratioSpread.controller.js';
import * as PosicionesController from '../controllers/ratioSpreadPosiciones.controller.js';
const router = Router();

/**
 * @openapi
 * /estrategias/ratio-spread/analizar:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Analiza un Ratio Spread / Backspread sin guardar
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               variante: { type: string, enum: [RATIO, BACKSPREAD] }
 *               tipo: { type: string, enum: [CALL, PUT] }
 *               k1: { type: number }
 *               k2: { type: number }
 *               mercado: { type: object }
 *     responses:
 *       200: { description: Análisis calculado }
 */
// Calculadoras (no guardan): /analizar revisa una combinación, /sugerir propone strikes.
router.post('/analizar', RatioSpreadController.analizar);

/**
 * @openapi
 * /estrategias/ratio-spread/sugerir:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Sugiere los mejores strikes (K1 ~0.50, K2 ~0.30)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string }
 *               tipo: { type: string }
 *               vencimiento: { type: string }
 *     responses:
 *       200: { description: Top de combinaciones }
 */
router.post('/sugerir', RatioSpreadController.sugerir);

// La ruta vieja GET /cadena/:ticker se quitó: usa GET /cadenas-opciones/{ticker}/vivo (misma respuesta).

/**
 * @openapi
 * /estrategias/ratio-spread:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Lista posiciones guardadas
 *     responses:
 *       200: { description: OK }
 */
// Posiciones guardadas: CRUD + ejecutar + seguimiento.
router.get('/', PosicionesController.listar);

/**
 * @openapi
 * /estrategias/ratio-spread:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Guarda una nueva posición (BORRADOR)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string }
 *               variante: { type: string }
 *               tipo: { type: string }
 *               k1: { type: number }
 *               k2: { type: number }
 *     responses:
 *       201: { description: Posición creada }
 */
router.post('/', PosicionesController.crear);

/**
 * @openapi
 * /estrategias/ratio-spread/{id}/ejecutar:
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Envía la orden multi-leg a Alpaca
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Orden enviada }
 */
router.post('/:id/ejecutar', PosicionesController.ejecutar);

/**
 * @openapi
 * /estrategias/ratio-spread/{id}/seguimiento:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Consulta si la orden ya se llenó en Alpaca
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Seguimiento obtenido }
 */
router.get('/:id/seguimiento', PosicionesController.seguimiento);

// ---------- Rutas restauradas (estaban en el commit 2d132dd "Fase 6" y se perdieron en def31ca) ----------
// Van DESPUÉS de las rutas fijas (/analizar, /sugerir) para que Express no las tome como :id.

/**
 * @openapi
 * /estrategias/ratio-spread/{id}:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Consulta una posición guardada
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Posición encontrada }
 *       400: { description: id inválido }
 *       404: { description: No existe }
 *   put:
 *     tags: [Ratio Spread]
 *     summary: Modifica una posición en BORRADOR y recalcula el análisis
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               k1: { type: number }
 *               k2: { type: number }
 *               ratio: { type: object }
 *               mercado: { type: object }
 *               primas: { type: object }
 *               simbolos_occ: { type: object }
 *     responses:
 *       200: { description: Posición actualizada }
 *       400: { description: Datos inválidos }
 *       404: { description: No existe }
 *       409: { description: La posición no está en BORRADOR }
 *   delete:
 *     tags: [Ratio Spread]
 *     summary: Elimina una posición en BORRADOR
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Posición eliminada }
 *       404: { description: No existe }
 *       409: { description: La posición no está en BORRADOR }
 */
router.get('/:id', PosicionesController.obtener);
router.put('/:id', PosicionesController.actualizar);
router.delete('/:id', PosicionesController.eliminar);

// CRUD del subdocumento piernas (cada cambio recalcula el análisis)
/**
 * @openapi
 * /estrategias/ratio-spread/{id}/piernas:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Lista las patas de una posición
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Patas de la posición }
 *   post:
 *     tags: [Ratio Spread]
 *     summary: Agrega una pata (solo BORRADOR) y recalcula
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accion: { type: string, enum: [COMPRA, VENTA] }
 *               tipo: { type: string, enum: [CALL, PUT] }
 *               strike: { type: number }
 *               cantidad: { type: integer }
 *               prima: { type: number }
 *     responses:
 *       201: { description: Pata agregada }
 *       400: { description: Datos inválidos }
 *       409: { description: La posición no está en BORRADOR }
 * /estrategias/ratio-spread/{id}/piernas/{piernaId}:
 *   get:
 *     tags: [Ratio Spread]
 *     summary: Consulta una pata
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: piernaId, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Pata encontrada }
 *       404: { description: No existe }
 *   put:
 *     tags: [Ratio Spread]
 *     summary: Modifica una pata (solo BORRADOR) y recalcula
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: piernaId, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object }
 *     responses:
 *       200: { description: Pata actualizada }
 *       409: { description: La posición no está en BORRADOR }
 *   delete:
 *     tags: [Ratio Spread]
 *     summary: Elimina una pata (solo BORRADOR) y recalcula
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: piernaId, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Pata eliminada }
 *       409: { description: La posición no está en BORRADOR }
 */
// Piernas de una posición: /:id es la posición y /:piernaId una de sus piernas.
router.get('/:id/piernas', PosicionesController.listarPiernas);
router.post('/:id/piernas', PosicionesController.agregarPierna);
router.get('/:id/piernas/:piernaId', PosicionesController.obtenerPierna);
router.put('/:id/piernas/:piernaId', PosicionesController.actualizarPierna);
router.delete('/:id/piernas/:piernaId', PosicionesController.eliminarPierna);

export default router;
