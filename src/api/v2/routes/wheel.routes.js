// ====================================================================================================
// ARCHIVO: routes/wheel.routes.js  →  RUTAS DE THE WHEEL
// DIRECCIÓN BASE: /api/v2/estrategias/wheel  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// FLUJO: crear put (BORRADOR) → ejecutar → seguimiento → avanzar (asignado → acciones → covered call) → cerrar / rolar.
// /ciclos/... agrupa todas las posiciones de una misma vuelta de la rueda (ciclo_id).
// ====================================================================================================
import { Router } from 'express';
import * as WheelController from '../controllers/wheel.controller.js';

const router = Router();

// =====================================================================
// 1. CREAR EL PUT (Inicio del ciclo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel:
 *   post:
 *     tags: [The Wheel]
 *     summary: Crea una nueva posición de The Wheel (Put o Covered Call)
 *     description: >
 *       Queda en BORRADOR hasta que la mandes con /ejecutar (ahí la prima es opcional: si no la mandas,
 *       /ejecutar usa el MID de la cadena de Alpaca). Con simulacion=true queda ABIERTA sin pasar por
 *       Alpaca, para probar el ciclo completo con /avanzar; en ese caso prima_cobrada es obligatoria.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string, example: "AAPL" }
 *               tipo_operacion: { type: string, enum: [CASH_SECURED_PUT, COVERED_CALL], example: "CASH_SECURED_PUT" }
 *               strike: { type: number, example: 340 }
 *               fecha_vencimiento: { type: string, example: "2026-12-18" }
 *               prima_cobrada: { type: number, example: 1.42, description: "Opcional en BORRADOR; obligatoria con simulacion" }
 *               contratos: { type: number, example: 1 }
 *               fecha_apertura: { type: string, example: "2026-11-10", description: "Opcional; por defecto hoy" }
 *               ciclo_id: { type: string, description: "Solo para COVERED_CALL: el ciclo del put asignado" }
 *               estrategia_id: { type: string, description: "Opcional: UUID de la tabla estrategias de Supabase" }
 *               simulacion: { type: boolean, example: false, description: "true = ABIERTA sin Alpaca (pruebas)" }
 *     responses:
 *       201:
 *         description: Posición creada (BORRADOR, o ABIERTA con simulacion)
 *       400:
 *         description: Datos inválidos o estrategia_id inexistente
 */
router.post('/', WheelController.crear);

// =====================================================================
// 2. ANALIZAR (Cálculo matemático previo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/analizar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Analiza una pata de The Wheel (CSP o Covered Call) sin guardar
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ticker: { type: string, example: "AAPL" }
 *               tipo_operacion: { type: string, enum: [CASH_SECURED_PUT, COVERED_CALL], example: "CASH_SECURED_PUT" }
 *               strike: { type: number, example: 340 }
 *               fecha_vencimiento: { type: string, example: "2026-12-18" }
 *               prima_cobrada: { type: number, example: 1.42 }
 *               contratos: { type: number, example: 1 }
 *               precio_subyacente: { type: number, example: 345 }
 *               volatilidad: { type: number, example: 0.25 }
 *     responses:
 *       200:
 *         description: Análisis calculado
 */
router.post('/analizar', WheelController.analizar);

// =====================================================================
// 3. EJECUTAR (Enviar orden real a Alpaca)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/ejecutar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Envía la orden de la opción a Alpaca (Paper Trading)
 *     description: >
 *       Orden límite de venta. Precio: el precio_limite que mandes (número, "BID" o "MID"); si no mandas,
 *       la prima_cobrada de la posición; si la posición no tiene prima, el MID de la cadena de Alpaca.
 *       Antes de enviar revisa el poder de compra (put) o que tengas las acciones (call).
 *       No manda dos órdenes aunque se llame dos veces al mismo tiempo: la segunda petición recibe 409, y la orden
 *       lleva client_order_id = wheel-{id}-abrir, que Alpaca no acepta repetido.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID de la posición a ejecutar
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_limite: { oneOf: [{ type: number }, { type: string, enum: [BID, MID] }], example: "MID" }
 *     responses:
 *       200:
 *         description: Orden enviada al broker (precio_limite, origen_precio y client_order_id en la respuesta)
 *       409:
 *         description: Ya tiene orden, no está en BORRADOR/ABIERTA u otra solicitud la está mandando en este momento
 *       422:
 *         description: No alcanza el poder de compra, faltan acciones o no hay cotización
 */
router.post('/:id/ejecutar', WheelController.ejecutar);

// =====================================================================
// 3b. SEGUIMIENTO DE LA ORDEN (ENVIADA → ABIERTA / CANCELADA)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/seguimiento:
 *   get:
 *     tags: [The Wheel]
 *     summary: Consulta en Alpaca la orden enviada y actualiza el estado de la posición
 *     description: >
 *       Si la orden se llenó, la posición pasa a ABIERTA y la prima queda con el precio de ejecución real.
 *       Si se canceló, expiró o fue rechazada sin llenarse, pasa a CANCELADA. Si la posición está ABIERTA y tiene
 *       una orden de cerrar o rolar pendiente, consulta esa orden: llena → se aplica (RECOMPRADA, y al rolar se crea
 *       la posición nueva); cancelada, rechazada o expirada → la operación queda CANCELADA y la posición igual.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID de la posición
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Estado de la orden y de la posición
 *       400:
 *         description: La posición no tiene orden enviada
 *       404:
 *         description: Posición no encontrada
 */
router.get('/:id/seguimiento', WheelController.seguimiento);

// =====================================================================
// 4. AVANZAR (Simular Asignación o Expiración)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/avanzar:
 *   put:
 *     tags: [The Wheel]
 *     summary: Avanza el estado de una posición ABIERTA (Asignar, Expirar o Ejercer)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID de la posición a avanzar
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accion: { type: string, enum: [ASIGNAR, EXPIRAR, EJERCER], example: "ASIGNAR" }
 *     responses:
 *       200:
 *         description: Ciclo avanzado correctamente
 *       400:
 *         description: Error de validación
 *       404:
 *         description: Posición no encontrada
 *       409:
 *         description: La posición está en BORRADOR, ENVIADA o ya no está abierta
 */
router.put('/:id/avanzar', WheelController.avanzar);

// =====================================================================
// 4b. CERRAR ANTES DEL VENCIMIENTO (recomprar la opción)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/cerrar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Recompra la opción vendida antes de que venza (buy_to_close)
 *     description: >
 *       Útil con la regla del 50%: cuando ya ganaste la mitad de la prima (lo dice /ciclos/{ciclo_id}/vivo),
 *       recompras y liberas el capital. Manda una orden límite de compra; la posición sigue ABIERTA hasta que
 *       se llene (GET /{id}/seguimiento) y entonces pasa a RECOMPRADA con ganancia = prima − recompra.
 *       En una posición simulada (sin orden en Alpaca) se registra directo con el precio_limite que mandes.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               precio_limite: { oneOf: [{ type: number }, { type: string, enum: [MID, ASK] }], example: "MID" }
 *     responses:
 *       200:
 *         description: Orden de recompra enviada (o recompra simulada registrada)
 *       400:
 *         description: Es ACCIONES, o es simulada y falta precio_limite
 *       404:
 *         description: Posición no encontrada
 *       409:
 *         description: No está ABIERTA, ya tiene una operación pendiente u otra solicitud la está mandando
 *       422:
 *         description: Sin cotización (mercado cerrado) o Alpaca rechazó la orden
 */
router.post('/:id/cerrar', WheelController.cerrar);

// =====================================================================
// 4c. ROLAR (recomprar la opción y vender otra más lejana en una sola orden)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}/rolar:
 *   post:
 *     tags: [The Wheel]
 *     summary: Rola el put o la call (buy_to_close + sell_to_open en una sola orden mleg)
 *     description: >
 *       Put: mismo strike o más abajo y fuera del dinero (el colateral no sube). Call: strike mayor o igual al
 *       costo base y fuera del dinero. Siempre vence después de la opción actual. Sin strike, escoge delta ≈ 0.30
 *       a 30-45 días. Solo rola si deja crédito, salvo permitir_debito = true. La posición no cambia hasta que la
 *       orden se llene (GET /{id}/seguimiento): entonces la vieja queda RECOMPRADA y se crea la nueva ABIERTA en el
 *       mismo ciclo. En una posición simulada manda strike, fecha_vencimiento, prima_nueva y precio_recompra.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               strike: { type: number, description: Opcional; con fecha_vencimiento escoge ese contrato }
 *               fecha_vencimiento: { type: string, format: date }
 *               permitir_debito: { type: boolean, default: false }
 *               prima_nueva: { type: number, description: Solo en simulación }
 *               precio_recompra: { type: number, description: Solo en simulación }
 *     responses:
 *       200:
 *         description: Orden del rol enviada (o rol simulado registrado)
 *       400:
 *         description: Es ACCIONES, o es simulada y faltan datos
 *       404:
 *         description: Posición no encontrada
 *       409:
 *         description: No está ABIERTA, ya tiene una operación pendiente u otra solicitud la está mandando
 *       422:
 *         description: Sin contrato que cumpla las reglas, el rol sería débito, sin cotización o Alpaca rechazó la orden
 */
router.post('/:id/rolar', WheelController.rolar);

// =====================================================================
// 5. VER EL RESUMEN (P&L del ciclo)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}/resumen:
 *   get:
 *     tags: [The Wheel]
 *     summary: Obtiene el resumen con P&L, primas totales y estado del ciclo
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         description: ID del ciclo (compartido entre Put, Acciones y Call)
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Resumen obtenido
 *       404:
 *         description: Ciclo no encontrado
 */
router.get('/ciclos/:ciclo_id/resumen', WheelController.resumen);

// =====================================================================
// 6. ESTADO EN VIVO (Ganancia o pérdida al instante)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}/vivo:
 *   get:
 *     tags: [The Wheel]
 *     summary: Te dice cuánto estás ganando o perdiendo en tiempo real
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Estado en vivo obtenido
 */
router.get('/ciclos/:ciclo_id/vivo', WheelController.estadoEnVivo);

// =====================================================================
// 7. LISTAR POSICIONES (Para ver el historial)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel:
 *   get:
 *     tags: [The Wheel]
 *     summary: Lista las posiciones de The Wheel (paginado)
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string }, example: AAPL }
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ENVIADA, ABIERTA, CERRADA, ASIGNADA, EXPIRADA, RECOMPRADA, CANCELADA] } }
 *       - { in: query, name: ciclo_id, schema: { type: string } }
 *       - { in: query, name: estrategia_id, schema: { type: string } }
 *       - { in: query, name: limite, schema: { type: integer, default: 50, maximum: 200 } }
 *       - { in: query, name: pagina, schema: { type: integer, default: 1 } }
 *     responses:
 *       200:
 *         description: "{ total, pagina, limite, items }"
 */
router.get('/', WheelController.listar);

// =====================================================================
// 8. SINCRONIZAR CON ALPACA (va ANTES de /:id para que Express no la tome como id)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/sincronizar:
 *   get:
 *     tags: [The Wheel]
 *     summary: Compara las posiciones de la API con las de Alpaca (solo lectura)
 *     description: >
 *       Regresa lo que coincide, lo que no cuadra (con una sugerencia de qué hacer: ejecutar, seguimiento,
 *       ASIGNAR, EXPIRAR o EJERCER) y lo que está en Alpaca pero no en la API. No cambia nada.
 *     responses:
 *       200:
 *         description: Comparación calculada
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
router.get('/sincronizar', WheelController.sincronizar);

// =====================================================================
// 8b. DETECTAR ASIGNACIONES Y EXPIRACIONES (va ANTES de /:id)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/detectar:
 *   get:
 *     tags: [The Wheel]
 *     summary: Busca en Alpaca asignaciones y expiraciones de tus opciones abiertas (vista previa, no cambia nada)
 *     description: >
 *       Lee las actividades de la cuenta (OPASN = asignación, OPEXP = expiración) y dice qué /avanzar le toca
 *       a cada opción ABIERTA que se mandó a Alpaca: ASIGNAR (put), EJERCER (call) o EXPIRAR.
 *     responses:
 *       200:
 *         description: "{ eventos, sin_evento }"
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 *   post:
 *     tags: [The Wheel]
 *     summary: Igual que el GET, pero aplica /avanzar a cada evento encontrado
 *     responses:
 *       200:
 *         description: "{ eventos (con aplicado y mensaje o error), sin_evento }"
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
router.get('/detectar', WheelController.detectar);
router.post('/detectar', WheelController.detectar);

// =====================================================================
// 9. OBTENER UNA POSICIÓN
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/{id}:
 *   get:
 *     tags: [The Wheel]
 *     summary: Obtiene una posición por su _id
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Posición encontrada
 *       400:
 *         description: _id inválido
 *       404:
 *         description: Posición no encontrada
 *   delete:
 *     tags: [The Wheel]
 *     summary: Borra una posición sin orden viva en Alpaca (BORRADOR, ABIERTA sin orden, CANCELADA o ACCIONES viejas sin ciclo)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Posición eliminada
 *       404:
 *         description: Posición no encontrada
 *       409:
 *         description: Tiene una orden viva en Alpaca, es ACCIONES o el ciclo ya avanzó
 */
router.get('/:id', WheelController.obtener);
router.delete('/:id', WheelController.eliminar);

// =====================================================================
// 10. BORRAR UN CICLO COMPLETO (limpiar pruebas)
// =====================================================================
/**
 * @openapi
 * /estrategias/wheel/ciclos/{ciclo_id}:
 *   delete:
 *     tags: [The Wheel]
 *     summary: Borra todas las posiciones de un ciclo (no permite borrar ciclos con algo abierto en Alpaca)
 *     parameters:
 *       - in: path
 *         name: ciclo_id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Cuántas posiciones se borraron
 *       404:
 *         description: Ciclo no encontrado
 *       409:
 *         description: El ciclo tiene posiciones abiertas en Alpaca
 */
router.delete('/ciclos/:ciclo_id', WheelController.eliminarCiclo);

export default router;
