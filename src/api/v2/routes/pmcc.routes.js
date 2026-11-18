// ====================================================================================================
// ARCHIVO: routes/pmcc.routes.js  →  RUTAS DE PMCC (POOR MAN'S COVERED CALL)
// DIRECCIÓN BASE: /api/v2/estrategias/pmcc  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// FLUJO: analizar / optimizar → crear (BORRADOR) → ejecutar (orden al broker) → seguimiento → rolar el call corto.
// ====================================================================================================
import { Router } from 'express';
import * as PMCCController from '../controllers/pmcc.controller.js';

const router = Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     PMCCInput:
 *       type: object
 *       required: [ticker, precio_subyacente, k_leaps, k_short, fecha_leaps, fecha_short]
 *       properties:
 *         ticker:            { type: string, example: AAPL }
 *         precio_subyacente: { type: number, example: 343.39 }
 *         k_leaps:           { type: number, example: 220, description: Strike de la LEAPS comprada (debe ser menor que k_short) }
 *         k_short:           { type: number, example: 360, description: Strike de la CALL vendida }
 *         fecha_leaps:       { type: string, format: date, example: "2027-12-17", description: Vencimiento de la LEAPS (posterior al de la pata corta) }
 *         fecha_short:       { type: string, format: date, example: "2026-11-20" }
 *         prima_leaps:       { type: number, example: 142.00, description: Prima de mercado de la LEAPS (si se omite se usa el modelo) }
 *         prima_short:       { type: number, example: 5.02, description: Prima de mercado de la CALL corta (si se omite se usa el modelo) }
 *         volatilidad:       { type: number, example: 0.27, description: Por defecto 0.30 }
 *         tasa_libre_riesgo: { type: number, example: 0.05, description: Por defecto 0.05 }
 *     PMCCError:
 *       type: object
 *       properties:
 *         message: { type: string }
 *         success: { type: boolean, example: false }
 *         fail:    { type: boolean, example: true }
 */

/**
 * @openapi
 * /estrategias/pmcc/analizar:
 *   post:
 *     tags: [PMCC]
 *     summary: Analiza una PMCC (Poor Man's Covered Call) sin guardar
 *     description: >
 *       Compra una CALL LEAPS (ITM) y vende una CALL de corto plazo. Calcula débito neto,
 *       breakeven, ganancia/pérdida máxima y griegas. Regla de validación: el ancho entre
 *       strikes (k_short - k_leaps) debe ser mayor que el débito neto, y el LEAPS debe tener delta de 0.80 o más.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/PMCCInput'
 *     responses:
 *       200:
 *         description: Análisis calculado (incluye debito_neto, ancho_strikes y margen_ancho_debito)
 *       400:
 *         description: Datos inválidos (faltan campos, fechas incorrectas o k_leaps >= k_short)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Estructura inválida, el ancho entre strikes no supera el débito neto o el LEAPS tiene delta menor a 0.80
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/analizar', PMCCController.analizar);

/**
 * @openapi
 * /estrategias/pmcc/optimizar:
 *   post:
 *     tags: [PMCC]
 *     summary: Busca las mejores PMCC con la cadena real de Alpaca
 *     description: >
 *       Toma los calls de los dos vencimientos, elige candidatos LEAPS (delta 0.80 a 0.95, dentro del dinero)
 *       y cortos (delta 0.15 a 0.40, fuera del dinero), analiza cada combinación con el mismo motor de
 *       /analizar, descarta las que no cumplen ancho > débito y ordena el resto por puntaje (0 a 100):
 *       35% rendimiento mensual, 25% retorno máximo, 20% colchón de la regla, 10% breakeven, 10% liquidez.
 *       Cada resultado trae body_para_guardar, listo para POST /estrategias/pmcc.
 *       Las fechas son opcionales: si faltan, escoge el vencimiento con precio más cercano a 35 días
 *       (entre 30 y 45) para el corto y el primero a más de 1 año para el LEAPS.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [ticker]
 *             properties:
 *               ticker:            { type: string, example: AAPL }
 *               venc_short:        { type: string, format: date, example: "2026-11-20", description: Opcional; obligatorio con contratos_short }
 *               venc_leaps:        { type: string, format: date, example: "2027-12-17", description: Opcional; obligatorio con contratos_leaps }
 *               top:               { type: integer, example: 5, description: Cuántas regresar (1 a 20) }
 *               precio_subyacente: { type: number, description: Si se omite se pide a Alpaca }
 *               tasa_libre_riesgo: { type: number, example: 0.05 }
 *               filtros:           { type: object, description: Cambia los rangos de delta o spread_max }
 *               contratos_short:   { type: array, items: { type: object }, description: Solo para probar sin mercado (strike, bid, ask, delta, iv) }
 *               contratos_leaps:   { type: array, items: { type: object }, description: Solo para probar sin mercado }
 *     responses:
 *       200:
 *         description: Lista "mejores" ordenada por puntaje, con métricas y body_para_guardar
 *       400:
 *         description: Faltan datos o fechas inválidas
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: No hay candidatos con precio (mercado cerrado) o ninguna combinación cumple la regla
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/optimizar', PMCCController.optimizar);

/**
 * @openapi
 * /estrategias/pmcc:
 *   post:
 *     tags: [PMCC]
 *     summary: Guarda una PMCC en BORRADOR
 *     description: Aplica las mismas validaciones que /analizar y genera los símbolos OCC de cada pierna.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/PMCCInput'
 *     responses:
 *       201:
 *         description: PMCC creada en estado BORRADOR
 *       400:
 *         description: Datos inválidos
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Estructura inválida, el ancho entre strikes no supera el débito neto o el LEAPS tiene delta menor a 0.80
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/', PMCCController.crear);

/**
 * @openapi
 * /estrategias/pmcc/{id}/ejecutar:
 *   post:
 *     tags: [PMCC]
 *     summary: Envía la PMCC a Alpaca como orden multi-pierna límite
 *     description: >
 *       Solo funciona si la posición está en BORRADOR. Envía una orden mleg de tipo limit
 *       con limit_price igual al débito neto. Al enviarla, la posición pasa a ENVIADA.
 *       Si alguna prima proviene del modelo Black-Scholes y no del mercado, se rechaza
 *       con 422 para no mandar un precio límite alejado del real.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: _id de la PMCC devuelto al guardar
 *         example: 6ad6cc0b1970762a6fd4da11
 *     responses:
 *       200:
 *         description: Orden enviada (devuelve estado y orden_id de Alpaca)
 *       400:
 *         description: _id inválido, piernas sin símbolo OCC o débito no calculable
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       404:
 *         description: Posición PMCC no encontrada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       409:
 *         description: La posición no está en BORRADOR
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Alguna prima viene del modelo y no del mercado (falta prima_leaps o prima_short reales)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/:id/ejecutar', PMCCController.ejecutar);

/**
 * @openapi
 * /estrategias/pmcc/{id}/rolar:
 *   post:
 *     tags: [PMCC]
 *     summary: Rola el call corto de una PMCC abierta
 *     description: >
 *       Solo funciona si la posición está en ABIERTA. Elige un nuevo call corto con delta cercana a 0.30,
 *       vencimiento de 30 a 45 días y strike fuera del dinero; valida que el ancho entre strikes supere el
 *       débito acumulado y envía una sola orden mleg a Alpaca paper con buy_to_close del corto actual y
 *       sell_to_open del nuevo. Guarda el rol en el arreglo rolls como PENDIENTE y conserva ABIERTA; la pata
 *       corta y el análisis cambian hasta que la orden se llena (lo detecta GET /{id}/seguimiento). Si Alpaca
 *       ya la reporta llena en la respuesta, se aplica de inmediato (estado_rol APLICADO).
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: _id de la PMCC en estado ABIERTA
 *         example: 6ad6cc0b1970762a6fd4da11
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_subyacente: { type: number, description: Opcional; si se omite se pide a Alpaca }
 *     responses:
 *       200:
 *         description: Rol enviado (devuelve estado_rol PENDIENTE o APLICADO, orden_id, corto anterior/nuevo y débito acumulado)
 *       400:
 *         description: _id inválido o body inválido
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       404:
 *         description: Posición PMCC no encontrada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       409:
 *         description: La posición no está en ABIERTA o ya tiene un rol PENDIENTE
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       422:
 *         description: Sin candidato, corto vencido/sin OCC o el ancho no supera el débito acumulado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       502:
 *         description: Alpaca rechazó la orden de rol
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.post('/:id/rolar', PMCCController.rolar);

/**
 * @openapi
 * /estrategias/pmcc/{id}/seguimiento:
 *   get:
 *     tags: [PMCC]
 *     summary: Consulta el estado de la orden en Alpaca
 *     description: >
 *       Consulta la orden en Alpaca y actualiza la posición: filled pasa a ABIERTA,
 *       partially_filled a PARCIAL, canceled a CANCELADA, rejected a RECHAZADA y expired a EXPIRADA.
 *       Guarda precio y cantidad ejecutada. En estados terminales responde con lo guardado
 *       (_desdeCache: true) sin volver a consultar la orden de apertura. Si la PMCC está ABIERTA y tiene
 *       un rol PENDIENTE, consulta la orden del rol: llena → cambia la pata corta y el análisis (APLICADO);
 *       cancelada, rechazada o expirada → CANCELADO y la PMCC se queda igual. Lo devuelve en el campo rol.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: _id de la PMCC
 *         example: 6ad6cc0b1970762a6fd4da11
 *     responses:
 *       200:
 *         description: Estado de la posición y orden de Alpaca
 *       400:
 *         description: _id inválido o no hay orden enviada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 *       404:
 *         description: Posición PMCC no encontrada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PMCCError' }
 */
router.get('/:id/seguimiento', PMCCController.seguimiento);

/**
 * @openapi
 * /estrategias/pmcc:
 *   get:
 *     tags: [PMCC]
 *     summary: Lista las posiciones PMCC guardadas (paginado)
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string }, example: AAPL }
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ENVIADA, PARCIAL, ABIERTA, CERRADA, EXPIRADA, CANCELADA, RECHAZADA] } }
 *       - { in: query, name: limite, schema: { type: integer, default: 50, maximum: 200 } }
 *       - { in: query, name: pagina, schema: { type: integer, default: 1 } }
 *     responses:
 *       200:
 *         description: "{ total, pagina, limite, items }"
 */
router.get('/', PMCCController.listar);

/**
 * @openapi
 * /estrategias/pmcc/{id}:
 *   get:
 *     tags: [PMCC]
 *     summary: Obtiene una PMCC por _id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Posición PMCC }
 *       400: { description: _id inválido }
 *       404: { description: Posición PMCC no encontrada }
 *   delete:
 *     tags: [PMCC]
 *     summary: Borra una PMCC que no tiene nada vivo en Alpaca
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: PMCC eliminada }
 *       404: { description: Posición PMCC no encontrada }
 *       409: { description: 'Está ENVIADA, PARCIAL o ABIERTA en Alpaca' }
 */
router.get('/:id', PMCCController.obtener);
router.delete('/:id', PMCCController.eliminar);

export default router;