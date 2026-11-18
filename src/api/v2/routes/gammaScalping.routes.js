// ====================================================================================================
// ARCHIVO: routes/gammaScalping.routes.js  →  RUTAS DE GAMMA SCALPING
// DIRECCIÓN BASE: /api/v2/estrategias/gamma-scalping  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// FLUJO: analizar → crear (BORRADOR) → ejecutar (orden al broker) → seguimiento / ajustar delta → cerrar.
// ====================================================================================================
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
 * /estrategias/gamma-scalping/{id}/ejecutar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Manda al broker (paper) la compra de las opciones del straddle
 *     description: >
 *       Toma una posición en BORRADOR con primas de MERCADO (las de GET /recomendaciones o las que mandaste en
 *       primas) y envía UNA orden límite multi-pata (buy_to_open del call y del put) con
 *       client_order_id gamma-{id}-abrir, revisando antes el poder de compra. La posición queda ENVIADA.
 *       Las acciones de cobertura no se mandan: se anotan cuando la orden se llena (GET /:id/orden).
 *       Va al broker de la cabecera x-broker (alpaca, webull o ibkr; Alpaca si no viene) y lo guarda en
 *       broker.nombre: /orden y /cerrar consultan después ese mismo broker.
 *       Las órdenes de opciones solo se llenan de 9:30 a 16:00 hora de Nueva York.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: header, name: x-broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] }, description: "Broker que recibe la orden (Alpaca por defecto). Se guarda en broker.nombre" }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_limite: { type: number, description: "Débito límite por acción; por defecto la suma de las primas" }
 *     responses:
 *       200: { description: Orden enviada (estado ENVIADA) }
 *       400: { description: Mercado cerrado o datos inválidos }
 *       409: { description: No está en BORRADOR, ya venció u otra petición está enviando }
 *       422: { description: Primas del modelo, accion_inicial VENTA o no alcanza el poder de compra }
 */
router.post('/:id/ejecutar', GammaController.ejecutar);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/orden:
 *   get:
 *     tags: [Gamma Scalping]
 *     summary: Estado de la orden de apertura en el broker (ENVIADA → ABIERTA cuando se llena)
 *     description: >
 *       Consulta la orden en el broker donde se mandó (broker.nombre). Si se llenó, guarda el precio real pagado, registra la apertura y la
 *       cobertura inicial (acciones a comprar o vender, calculadas con el precio de ese momento) y la posición
 *       pasa a ABIERTA. Si se canceló o rechazó sin llenarse, queda CANCELADA o RECHAZADA.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: precio_subyacente, required: false, schema: { type: number }, description: "Precio para la cobertura inicial; si no, el del broker" }
 *       - { in: query, name: solo_registro, required: false, schema: { type: boolean }, description: "true = la cobertura inicial solo se anota, no se manda al broker" }
 *       - { in: header, name: x-broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] }, description: "Opcional. Si no coincide con el broker donde se mandó la orden → 409" }
 *     responses:
 *       200: { description: "{ estado, llenada, broker, apertura?, orden_alpaca }" }
 *       409: { description: La cabecera x-broker pide otro broker distinto al de la orden }
 *       400: { description: La posición no tiene orden enviada }
 *       404: { description: No existe }
 */
router.get('/:id/orden', GammaController.ordenEstado);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/cerrar:
 *   post:
 *     tags: [Gamma Scalping]
 *     summary: Cierra la posición (vende las opciones y liquida las acciones de cobertura)
 *     description: >
 *       Si la posición se abrió por un broker (POST /:id/ejecutar), manda a ese mismo broker la venta de las opciones (sell_to_close, límite = valor_opciones
 *       o el valor de modelo) y la orden de mercado que deja en cero las acciones de cobertura (vende las que hay o recompra las que están en corto).
 *       Si se abrió a mano (abrir: true) o mandas solo_registro: true, solo registra el cierre.
 *       Calcula el P/L final (opciones + acciones − costos) y deja la posición en CERRADA.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: header, name: x-broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] }, description: "Opcional. Si no coincide con el broker donde se mandó la orden → 409" }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_subyacente: { type: number, description: "Precio al que se liquidan las acciones; si no, el del broker" }
 *               valor_opciones: { type: number, description: "Crédito por acción al vender las opciones (límite si va al broker)" }
 *               solo_registro: { type: boolean, description: "true = no mandar la orden al broker, solo registrar" }
 *     responses:
 *       200: { description: "{ estado: CERRADA, cierre, orden_cierre?, orden_acciones?, aviso }" }
 *       409: { description: No está ABIERTA, o la cabecera x-broker pide otro broker }
 */
router.post('/:id/cerrar', GammaController.cerrar);

/**
 * @openapi
 * /estrategias/gamma-scalping/{id}/seguimiento:
 *   get:
 *     tags: [Gamma Scalping]
 *     summary: Estado de una posición ABIERTA (delta total, rebalanceo pendiente y P/L)
 *     description: >
 *       Revalúa la posición con el precio de ahora (el del broker si no mandas precio_subyacente) y el tiempo
 *       que lleva abierta. Indica cuántas acciones comprar o vender y el P/L separado en opciones, acciones y costos.
 *       Si hay órdenes de acciones sin confirmar, primero pregunta al broker cómo quedaron y corrige el libro con el precio real.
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
 *       una operación a tu elección. El P/L lo calcula el servidor.
 *       Si la posición se abrió por un broker (POST /:id/ejecutar), la compra o venta de acciones se MANDA a ese broker
 *       como orden de mercado y luego se anota. Si se abrió a mano (abrir: true) o mandas solo_registro: true, solo se anota.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: header, name: x-broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] }, description: "Opcional. Si no coincide con el broker donde se abrió la posición → 409" }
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
 *               solo_registro: { type: boolean, description: "true = no mandar la orden de acciones al broker, solo anotarla" }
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
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ENVIADA, ABIERTA, CERRADA, CANCELADA, RECHAZADA] } }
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
 *     summary: Borra el registro (si está ABIERTA o ENVIADA hay que mandar ?confirmar=true; no cancela nada en el broker)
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