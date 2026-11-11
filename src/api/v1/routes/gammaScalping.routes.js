import { Router } from 'express';
import * as GammaController from '../controllers/gammaScalping.controller.js';

const router = Router();

/**
 * @openapi
 * /estrategias/gamma-scalping/analizar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Analiza una posición de Gamma Scalping sin guardar
 *     description: >
 *       Compra de opciones (largo gamma) cubierta con acciones. Estructuras: LEG (una pierna, como antes),
 *       STRADDLE (call + put en el mismo strike; es la recomendada) y STRANGLE (strike_call y strike_put).
 *       Devuelve las griegas, la cobertura inicial (acciones a comprar o vender), el perfil de gamma
 *       (movimiento diario de equilibrio, volatilidad de equilibrio, P/L por movimiento), una tabla de
 *       escenarios de volatilidad y una simulación Monte Carlo con la cobertura y sus costos.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [strike, fecha_vencimiento, mercado]
 *             properties:
 *               ticker: { type: string, example: AAPL }
 *               estructura: { type: string, enum: [LEG, STRADDLE, STRANGLE], description: "Por defecto STRADDLE (o LEG si mandas tipo_opcion)" }
 *               tipo_opcion: { type: string, enum: [CALL, PUT], description: "Solo para LEG" }
 *               strike: { type: number, example: 150 }
 *               strike_call: { type: number, description: "Solo STRANGLE" }
 *               strike_put: { type: number, description: "Solo STRANGLE; menor que strike_call" }
 *               fecha_vencimiento: { type: string, example: "2026-12-18" }
 *               cantidad_contratos: { type: integer, example: 1 }
 *               accion_inicial: { type: string, enum: [COMPRA, VENTA], description: "COMPRA = largo gamma (por defecto)" }
 *               primas: { type: object, description: "Opcional: { call, put } de mercado; si faltan se usa Black-Scholes" }
 *               ivs: { type: object, description: "Opcional: { call, put } volatilidad implícita de cada pierna" }
 *               umbral_delta_acciones: { type: number, example: 10, description: "Rebalancear si |delta total| supera estas acciones" }
 *               costo_por_accion: { type: number, example: 0.005 }
 *               costo_por_contrato: { type: number, example: 0.65 }
 *               volatilidad_realizada: { type: number, example: 0.4, description: "Opcional: tu estimación de la volatilidad realizada para la simulación" }
 *               dias_simulacion: { type: integer, example: 10 }
 *               mercado:
 *                 type: object
 *                 properties:
 *                   precio_subyacente: { type: number, example: 150 }
 *                   tasa_libre_riesgo: { type: number, example: 0.05 }
 *                   volatilidad: { type: number, example: 0.3 }
 *                   dividendos: { type: number, example: 0 }
 *     responses:
 *       200: { description: OK }
 *       400: { description: Cuerpo vacío, mercado ausente o datos inválidos }
 */
router.post('/analizar', GammaController.analizar);

/**
 * @openapi
 * /estrategias/gamma-scalping:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Guarda una posición de Gamma Scalping
 *     description: >
 *       Mismo cuerpo que /analizar, más ticker y fecha_vencimiento obligatorios. Con abrir=true la posición
 *       queda ABIERTA con la cobertura inicial ya registrada al precio de entrada; si no, queda en BORRADOR.
 *     responses:
 *       201: { description: Creada }
 *       400: { description: Datos inválidos }
 */
router.post('/', GammaController.crear);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/seguimiento:
 *   get:
 *     tags: [Gamma Scalping]
 *     summary: Estado de una posición ABIERTA (delta total, rebalanceo pendiente y P/L)
 *     description: >
 *       Revalúa la posición con el precio de ahora (el de Alpaca si no mandas precio_subyacente) y el tiempo
 *       que lleva abierta. Indica cuántas acciones comprar o vender y el P/L separado en opciones, acciones y costos.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: precio_subyacente, required: false, schema: { type: number } }
 *       - { in: query, name: volatilidad_actual, required: false, schema: { type: number }, description: "IV de hoy para valuar las opciones" }
 *     responses:
 *       200: { description: OK }
 *       404: { description: No existe }
 *       409: { description: No está ABIERTA o ya venció }
 */
router.get('/:id/seguimiento', GammaController.seguimiento);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/ajustar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Rebalancea la delta (compra o vende acciones de cobertura)
 *     description: >
 *       Sin cuerpo, calcula con el precio actual cuántas acciones operar y solo ajusta si la delta total
 *       salió del umbral (o si mandas forzar=true). También acepta accion + cantidad_acciones para registrar
 *       una operación ya hecha. El P/L lo calcula el servidor. No envía órdenes al broker.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_subyacente: { type: number }
 *               accion: { type: string, enum: [COMPRA, VENTA] }
 *               cantidad_acciones: { type: integer }
 *               forzar: { type: boolean }
 *               volatilidad_actual: { type: number }
 *     responses:
 *       200: { description: OK }
 *       409: { description: "La posición no está ABIERTA, o otra solicitud la ajustó al mismo tiempo (vuelve a consultar el seguimiento)" }
 */
router.post('/:id/ajustar', GammaController.ajustar);

/**
 * @openapi
 * /estrategias/gamma-scalping:
 *   get:
 *     tags: [Gamma Scalping]
 *     summary: Lista las posiciones de Gamma Scalping (paginado)
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string }, example: AAPL }
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ABIERTA, CERRADA] } }
 *       - { in: query, name: limite, schema: { type: integer, default: 50, maximum: 200 } }
 *       - { in: query, name: pagina, schema: { type: integer, default: 1 } }
 *     responses:
 *       200:
 *         description: "{ total, pagina, limite, items }"
 */
router.get('/', GammaController.listar);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}:
 *   get:
 *     tags: [Gamma Scalping]
 *     summary: Obtiene una posición por _id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Posición }
 *       400: { description: _id inválido }
 *       404: { description: No encontrada }
 *   delete:
 *     tags: [Gamma Scalping]
 *     summary: Borra una posición (si está ABIERTA hay que mandar ?confirmar=true)
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: confirmar, schema: { type: boolean } }
 *     responses:
 *       200: { description: Posición eliminada }
 *       404: { description: No encontrada }
 *       409: { description: Está ABIERTA y falta confirmar=true }
 */
router.get('/:id', GammaController.obtener);
router.delete('/:id', GammaController.eliminar);

export default router;