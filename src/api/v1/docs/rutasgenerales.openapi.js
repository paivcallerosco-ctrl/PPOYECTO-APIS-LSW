// Documentación OpenAPI de las rutas generales que no tenían comentarios @openapi.
// Este archivo no ejecuta nada: swagger-jsdoc solo lee los comentarios (ver docs/swagger.js).

/**
 * @openapi
 * /account:
 *   get:
 *     tags: [Broker]
 *     summary: Cuenta del broker (efectivo, poder de compra, estado)
 *     parameters:
 *       - { in: query, name: broker, schema: { type: string, default: alpaca } }
 *     responses:
 *       200: { description: Datos de la cuenta }
 *       503: { description: Faltan las llaves del broker en el .env }
 *       502: { description: El broker no respondió o rechazó la petición }
 *
 * /orders:
 *   get:
 *     tags: [Broker]
 *     summary: Órdenes del broker
 *     parameters:
 *       - { in: query, name: broker, schema: { type: string, default: alpaca } }
 *       - { in: query, name: status, schema: { type: string, enum: [open, closed, all] }, example: all }
 *       - { in: query, name: after, schema: { type: string, format: date }, example: '2026-11-01' }
 *       - { in: query, name: until, schema: { type: string, format: date } }
 *       - { in: query, name: limit, schema: { type: integer } }
 *     responses:
 *       200: { description: Lista de órdenes }
 *
 * /orders/{id}:
 *   get:
 *     tags: [Broker]
 *     summary: Una orden del broker
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: broker, schema: { type: string, default: alpaca } }
 *     responses:
 *       200: { description: Orden }
 *   delete:
 *     tags: [Broker]
 *     summary: Cancela una orden que no se ha llenado
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: broker, schema: { type: string, default: alpaca } }
 *     responses:
 *       200: { description: Orden cancelada }
 *       502: { description: El broker no la pudo cancelar }
 */

/**
 * @openapi
 * /posiciones:
 *   get:
 *     tags: [Posiciones]
 *     summary: Lista las posiciones
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string }, example: AAPL }
 *       - { in: query, name: estado, schema: { type: string, enum: [BORRADOR, ENVIADA, ABIERTA, CERRADA, ASIGNADA, EXPIRADA, CANCELADA] } }
 *     responses:
 *       200: { description: Lista de posiciones }
 *   post:
 *     tags: [Posiciones]
 *     summary: Crea una posición
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             ticker: AAPL
 *             tipo_operacion: CASH_SECURED_PUT
 *             strike: 330
 *             fecha_vencimiento: '2026-12-18'
 *             prima_cobrada: 4.15
 *             contratos: 1
 *             fecha_apertura: '2026-11-10'
 *     responses:
 *       201: { description: Posición creada }
 *       400: { description: Datos inválidos }
 *
 * /posiciones/{id}:
 *   get:
 *     tags: [Posiciones]
 *     summary: Una posición por _id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Posición }
 *       400: { description: _id inválido }
 *       404: { description: No encontrada }
 */

/**
 * @openapi
 * /resultados-valuacion:
 *   get:
 *     tags: [Resultados de valuación]
 *     summary: Lista resultados guardados en Supabase
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string } }
 *       - { in: query, name: modelo, schema: { type: string, enum: [BLACK_SCHOLES, BINOMIAL] } }
 *       - { in: query, name: tipo, schema: { type: string, enum: [CALL, PUT] } }
 *     responses:
 *       200: { description: Lista }
 *   post:
 *     tags: [Resultados de valuación]
 *     summary: Guarda un resultado
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             ticker: AAPL
 *             tipo: CALL
 *             modelo: BLACK_SCHOLES
 *             precio_subyacente: 100
 *             strike: 100
 *             fecha_vencimiento: '2027-02-10'
 *             tasa_libre_riesgo: 0.05
 *             volatilidad: 0.30
 *             precio_teorico: 6.5831
 *     responses:
 *       201: { description: Guardado }
 *       400: { description: 'Faltan campos obligatorios (ticker, tipo, modelo, precio_subyacente, strike, precio_teorico)' }
 *
 * /resultados-valuacion/{id}:
 *   get:
 *     tags: [Resultados de valuación]
 *     summary: Un resultado por id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Resultado }
 *       404: { description: No encontrado }
 *   put:
 *     tags: [Resultados de valuación]
 *     summary: Actualiza un resultado (mismas validaciones que el POST)
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { ticker: AAPL, tipo: CALL, modelo: BINOMIAL, precio_subyacente: 100, strike: 100, precio_teorico: 6.58 }
 *     responses:
 *       200: { description: Actualizado }
 *       404: { description: No encontrado }
 *   delete:
 *     tags: [Resultados de valuación]
 *     summary: Elimina un resultado
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Eliminado }
 *       404: { description: No encontrado }
 */

/**
 * @openapi
 * /quant/valuar:
 *   post:
 *     tags: [Motor F0]
 *     summary: Black-Scholes, Binomial CRR y griegas; guarda en Mongo y resume en Supabase
 *     description: Manda T (años) o fecha_vencimiento. Theta por día; vega y rho por 1%.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             ticker: AAPL
 *             tipo: CALL
 *             precio_subyacente: 100
 *             strike: 100
 *             T: 0.25
 *             tasa_libre_riesgo: 0.05
 *             volatilidad: 0.30
 *             dividendos: 0
 *             pasos: 200
 *             americana: false
 *     responses:
 *       201: { description: Valuación calculada y guardada }
 *       400: { description: 'Entradas inválidas o probabilidad binomial fuera de [0,1]' }
 *
 * /quant/iv:
 *   post:
 *     tags: [Motor F0]
 *     summary: Volatilidad implícita por Newton-Raphson y comparación contra Binomial
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             ticker: AAPL
 *             tipo: CALL
 *             precio_subyacente: 100
 *             strike: 100
 *             T: 0.25
 *             tasa_libre_riesgo: 0.05
 *             precio_mercado: 6.58
 *     responses:
 *       200: { description: IV calculada }
 *       400: { description: Entradas inválidas o precio fuera de los límites sin arbitraje }
 */

/**
 * @openapi
 * /metrics:
 *   get:
 *     tags: [Multi-pierna]
 *     summary: Métricas de una posición con las piernas en la query
 *     description: 'piernas = "ACCION:TIPO:STRIKE:CANTIDAD[:PRIMA[:VENCIMIENTO]]" separadas por coma.'
 *     parameters:
 *       - { in: query, name: piernas, required: true, schema: { type: string }, example: 'VENTA:CALL:100:1,COMPRA:CALL:110:2' }
 *       - { in: query, name: precio_subyacente, required: true, schema: { type: number }, example: 100 }
 *       - { in: query, name: T, schema: { type: number }, example: 0.25 }
 *       - { in: query, name: fecha_vencimiento, schema: { type: string, format: date } }
 *       - { in: query, name: tasa_libre_riesgo, required: true, schema: { type: number }, example: 0.05 }
 *       - { in: query, name: volatilidad, schema: { type: number }, example: 0.30 }
 *       - { in: query, name: dividendos, schema: { type: number } }
 *     responses:
 *       200: { description: 'Crédito neto, breakevens, máximos y griegas netas' }
 *       400: { description: Piernas o mercado inválidos }
 *   post:
 *     tags: [Multi-pierna]
 *     summary: Igual que GET /metrics con piernas y mercado en el body
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             piernas:
 *               - { accion: VENTA, tipo: CALL, strike: 100, cantidad: 1 }
 *               - { accion: COMPRA, tipo: CALL, strike: 110, cantidad: 2 }
 *             mercado: { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.30 }
 *     responses:
 *       200: { description: Métricas }
 *
 * /payoff-matrix:
 *   get:
 *     tags: [Multi-pierna]
 *     summary: Matriz de P/L (precios × días o × volatilidad) con las piernas en la query
 *     parameters:
 *       - { in: query, name: piernas, required: true, schema: { type: string }, example: 'VENTA:CALL:100:1,COMPRA:CALL:110:2' }
 *       - { in: query, name: precio_subyacente, required: true, schema: { type: number }, example: 100 }
 *       - { in: query, name: T, schema: { type: number }, example: 0.25 }
 *       - { in: query, name: tasa_libre_riesgo, required: true, schema: { type: number }, example: 0.05 }
 *       - { in: query, name: volatilidad, schema: { type: number }, example: 0.30 }
 *       - { in: query, name: eje, schema: { type: string, enum: [DIAS, VOLATILIDAD], default: DIAS } }
 *       - { in: query, name: puntos, schema: { type: integer, default: 21 } }
 *       - { in: query, name: columnas, schema: { type: integer, default: 5 } }
 *     responses:
 *       200: { description: Matriz de P/L por acción }
 *   post:
 *     tags: [Multi-pierna]
 *     summary: Igual que GET /payoff-matrix con todo en el body
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             piernas:
 *               - { accion: VENTA, tipo: CALL, strike: 100, cantidad: 1 }
 *               - { accion: COMPRA, tipo: CALL, strike: 110, cantidad: 2 }
 *             mercado: { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.30 }
 *             eje: DIAS
 *             puntos: 21
 *             columnas: 5
 *     responses:
 *       200: { description: Matriz de P/L }
 */

/**
 * @openapi
 * /legs:
 *   get:
 *     tags: [Legs]
 *     summary: Patas de una posición de Ratio Spread
 *     parameters:
 *       - { in: query, name: posicion_id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Patas }
 *       400: { description: Falta posicion_id }
 *   post:
 *     tags: [Legs]
 *     summary: Agrega una pata y recalcula el análisis
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { posicion_id: '<_id de la posición>', accion: COMPRA, tipo: CALL, strike: 110, cantidad: 1 }
 *     responses:
 *       201: { description: Pata agregada }
 *
 * /legs/{id}:
 *   get:
 *     tags: [Legs]
 *     summary: Una pata por id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Pata }
 *       404: { description: No encontrada }
 *   put:
 *     tags: [Legs]
 *     summary: Modifica una pata y recalcula
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { posicion_id: '<_id de la posición>', strike: 115 }
 *     responses:
 *       200: { description: Pata actualizada }
 *   delete:
 *     tags: [Legs]
 *     summary: Elimina una pata y recalcula
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: posicion_id, schema: { type: string } }
 *     responses:
 *       200: { description: Pata eliminada }
 */

/**
 * @openapi
 * /underlyings:
 *   get:
 *     tags: [Underlyings]
 *     summary: Lista subyacentes (con spot=true agrega el precio del broker)
 *     parameters:
 *       - { in: query, name: ticker, schema: { type: string } }
 *       - { in: query, name: sector, schema: { type: string } }
 *       - { in: query, name: activo, schema: { type: boolean } }
 *       - { in: query, name: spot, schema: { type: boolean } }
 *     responses:
 *       200: { description: Lista }
 *   post:
 *     tags: [Underlyings]
 *     summary: Crea un subyacente
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { ticker: AAPL, nombre: Apple Inc., sector: Tecnología, activo: true }
 *     responses:
 *       201: { description: Creado }
 *       400: { description: ticker o nombre inválidos }
 *
 * /underlyings/bulk:
 *   post:
 *     tags: [Underlyings]
 *     summary: Carga varios subyacentes
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             - { ticker: AAPL, nombre: Apple Inc. }
 *             - { ticker: MSFT, nombre: Microsoft Corp. }
 *     responses:
 *       201: { description: Creados }
 *
 * /underlyings/{id}:
 *   get:
 *     tags: [Underlyings]
 *     summary: Un subyacente por _id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Subyacente }
 *       404: { description: No encontrado }
 *   put:
 *     tags: [Underlyings]
 *     summary: Actualiza un subyacente
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { sector: Tecnología, activo: false }
 *     responses:
 *       200: { description: Actualizado }
 *   delete:
 *     tags: [Underlyings]
 *     summary: Elimina un subyacente
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Eliminado }
 */

/**
 * @openapi
 * /etiquetas:
 *   get:
 *     tags: [Etiquetas]
 *     summary: Lista las etiquetas de configuración (nunca guardan secretos)
 *     responses:
 *       200: { description: Lista }
 *   post:
 *     tags: [Etiquetas]
 *     summary: Crea una etiqueta
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { clave: sp500_universo, valor: [AAPL, MSFT, NVDA], descripcion: Universo para recomendaciones }
 *     responses:
 *       201: { description: Creada }
 *       400: { description: Falta clave o el valor parece un secreto }
 *
 * /etiquetas/clave/{clave}:
 *   get:
 *     tags: [Etiquetas]
 *     summary: Una etiqueta por clave
 *     parameters:
 *       - { in: path, name: clave, required: true, schema: { type: string }, example: sp500_universo }
 *     responses:
 *       200: { description: Etiqueta }
 *       404: { description: No encontrada }
 *
 * /etiquetas/{id}:
 *   get:
 *     tags: [Etiquetas]
 *     summary: Una etiqueta por _id
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Etiqueta }
 *       404: { description: No encontrada }
 *   put:
 *     tags: [Etiquetas]
 *     summary: Actualiza una etiqueta
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { valor: [AAPL, MSFT], descripcion: Universo reducido }
 *     responses:
 *       200: { description: Actualizada }
 *   delete:
 *     tags: [Etiquetas]
 *     summary: Elimina una etiqueta
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Eliminada }
 */

/**
 * @openapi
 * /recommend-option-symbol:
 *   post:
 *     tags: [Análisis]
 *     summary: Recomienda el contrato (símbolo OCC) más cercano a una delta objetivo
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { ticker: AAPL, tipo: PUT, delta_objetivo: 0.30, vencimiento: '2026-12-18' }
 *     responses:
 *       200: { description: Símbolo OCC recomendado }
 *       400: { description: 'ticker, tipo o delta_objetivo inválidos' }
 *
 * /analisis/preseleccion:
 *   get:
 *     tags: [Análisis]
 *     summary: Preselección de acciones del universo S&P 500
 *     parameters:
 *       - { in: query, name: criterio, schema: { type: string, enum: [mixed, momentum, liquidity, volatility], default: mixed } }
 *       - { in: query, name: top, schema: { type: integer, default: 5, maximum: 20 } }
 *       - { in: query, name: limite_universo, schema: { type: integer, default: 30, minimum: 5, maximum: 200 } }
 *     responses:
 *       200: { description: Candidatos ordenados }
 */

/**
 * @openapi
 * /protective-put:
 *   post:
 *     tags: [Coberturas]
 *     summary: Compra un put de protección sobre acciones (manda una orden a MERCADO a Alpaca)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { ticker: AAPL, cantidad_acciones: 100, vencimiento: '2026-12-18', strike_put: 320 }
 *     responses:
 *       201: { description: Orden enviada }
 *       404: { description: No existe el contrato en la cadena }
 *       502: { description: Alpaca rechazó la orden }
 *
 * /collar-spread:
 *   post:
 *     tags: [Coberturas]
 *     summary: Put comprado + call vendida sobre acciones (manda una orden a MERCADO a Alpaca)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example: { ticker: AAPL, cantidad_acciones: 100, vencimiento: '2026-12-18', strike_put: 320, strike_call: 370 }
 *     responses:
 *       201: { description: Orden enviada }
 *       404: { description: No existe el contrato en la cadena }
 *       502: { description: Alpaca rechazó la orden }
 */