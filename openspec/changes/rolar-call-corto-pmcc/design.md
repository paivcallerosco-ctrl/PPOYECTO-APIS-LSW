# Design

## Context

Ver `proposal.md` para la motivación y `specs/pmcc/spec.md` para los requisitos de comportamiento.

La PMCC actual guarda dos piernas (`COMPRA` LEAPS y `VENTA` corto) en `pmccs`, con primas, símbolos OCC y un bloque `analisis`. La ejecución existente (`pmcc.service.js` → `ejecutar`) manda una sola orden `mleg` con `buy_to_open` y `sell_to_open`, y el seguimiento reutiliza `doc.broker.orden_id`. El optimizador (`pmccOptimizar.service.js`) ya tiene la lógica de candidatos por delta, ventana de días y spread, pero sus helpers no están exportados y el alcance de este cambio solo permite tocar archivos de PMCC, así que el rol implementará su propia selección dentro de `pmcc.service.js`. El adaptador de Alpaca (`services/brokers/alpaca.adapter.js`) ya expone `obtenerCadena`, `obtenerSpot` y `enviarOrden`; no se modifica.

## Goals / Non-Goals

**Goals:**
- Rolar el corto con una sola orden `mleg` y dejar el documento PMCC consistente (pata corta nueva, análisis recalculado, historial `rolls`).
- Aplicar la regla `ancho > débito acumulado` con la base de costo real del ciclo, no con el débito original congelado.
- Reutilizar el motor F0 (`quant/valuar.js`) y el adaptador de Alpaca existentes, sin nuevas dependencias.

**Non-Goals:**
- Confirmar el llenado de la orden de rol ni agregar seguimiento específico del rol (el `seguimiento` actual sigue apuntando a la orden de apertura).
- Agregar autenticación: el proyecto no la tiene y este cambio está limitado a archivos de PMCC.
- Cerrar la LEAPS, cerrar el PMCC completo, rolar automáticamente por fecha o integrar Webull.
- Cambiar el optimizador, el adaptador de Alpaca o `routes/index.js` (la ruta ya está montada bajo `/estrategias/pmcc`).

## Decisions

### 1. Selección del nuevo corto en `pmcc.service.js`
- Obtener el spot con `getBroker('alpaca').obtenerSpot([ticker])`; si falla, aceptar `precio_subyacente` opcional en el body y, como último respaldo, usar `doc.market.precio_subyacente` solo para validar OTM (el precio de la cadena sigue siendo obligatorio).
- Pedir la cadena de la ventana de 30 a 45 días con `obtenerCadena(ticker, { vencimiento_desde, vencimiento_hasta, tipo: 'CALL' })` para elegir el nuevo corto.
- Para el corto actual, pedir una segunda cadena con `obtenerCadena(ticker, { vencimiento: doc.piernas[VENTA].fecha_vencimiento, tipo: 'CALL' })`, buscar el snapshot de su `simbolo_occ` y tomar su mid; si el símbolo no aparece, responder 422 sin enviar orden. No se usa la cadena de 30 a 45 días porque el corto actual vence antes de esa ventana.
- Parsear cada símbolo con `leerOCC`, descartar los que no sean CALL, los que no tengan `bid > 0`, `ask >= bid`, delta, spread relativo ≤ 0.15, strike ≤ spot o vencimiento ≥ LEAPS.
- Ordenar por `|delta − 0.30|` y desempatar por `|días − 35|`. Tomar el primero.
- Alternativa considerada: reutilizar `pmccOptimizar.service.js`; se descartó porque sus helpers no están exportados y modificarlo sale del alcance permitido.

### 2. Débito acumulado y regla del ancho
- La base es el débito acumulado previo (`doc.analisis.debito_neto`). Si no existe, se usa `prima_leaps_original − prima_corto_original` de las piernas guardadas (`COMPRA` y `VENTA`). Así el segundo rol y los siguientes conservan lo acumulado, en vez de recalcular con la prima del corto ya rotado.
- `costo_recompra` es el mid del corto actual (`(bid + ask) / 2`) obtenido de la segunda cadena filtrada a su propio vencimiento, no de la cadena de 30 a 45 días; si su símbolo OCC no aparece en esa cadena, se responde 422. `prima_nuevo_corto` es el mid del candidato elegido.
- `debito_acumulado = base + costo_recompra − prima_nuevo_corto`; en el primer rol la base equivale a `prima_leaps_original − prima_corto_original`.
- Validar `k_short_nuevo − k_leaps > debito_acumulado`; si no, `boom.badData` (422) con los valores redondeados a 2 decimales.
- Redondear a 4 decimales para cálculos y a 2 para mensajes, siguiendo el estilo del servicio actual.

### 3. Orden `mleg`
- `order_class: 'mleg'`, `qty: '1'`, `type: 'limit'`, `time_in_force: 'day'`.
- Pierna 1: símbolo OCC del corto actual, `side: 'buy'`, `position_intent: 'buy_to_close'`, `ratio_qty: '1'`.
- Pierna 2: símbolo OCC del nuevo corto, `side: 'sell'`, `position_intent: 'sell_to_open'`, `ratio_qty: '1'`.
- `limit_price = mid_corto_actual − mid_nuevo_corto`, formateado con 2 decimales e igual que `ejecutar`, que manda el débito en positivo. Alpaca usa positivo para débito y negativo para crédito; se manda tal cual, sin `Math.abs`.
- Si `enviarOrden` lanza, el error de boom sube (502) y no se toca el documento. La orden se envía antes de guardar para no dejar el PMCC actualizado si Alpaca rechaza.

### 4. Actualización de la pata corta y del análisis
- Reemplazar únicamente la pierna `VENTA`: `strike`, `fecha_vencimiento`, `T` en años, `prima` (mid de mercado), `prima_origen: 'MERCADO'`, `prima_modelo` (Black-Scholes), `volatilidad` (IV del contrato si viene, si no `doc.mercado.volatilidad`), `simbolo_occ` y `griegas`.
- Calcular `prima_modelo` y `griegas` con `bsCall`/`griegasCall` de `quant/valuar.js`, igual que `analizar`.
- Recalcular `doc.analisis` con `analisisPMCC` usando `debito = debito_acumulado` y el nuevo `T_short`; actualizar `ancho_strikes`, `margen_ancho_debito`, `griegas_netas` y `por_contrato` para que el documento no quede con datos del corto viejo.
- No tocar `doc.piernas[COMPRA]`, `doc.broker` ni `doc.estado`; la PMCC sigue `ABIERTA`.

### 5. Historial `rolls` en el modelo
Agregar al esquema `pmcc.js` un arreglo `rolls` con subdocumento:
- `fecha` (Date, por defecto `Date.now`),
- `corto_anterior`: `{ strike, fecha_vencimiento, prima_recompra }`,
- `corto_nuevo`: `{ strike, fecha_vencimiento, prima }`,
- `debito_acumulado` (Number),
- `orden_id` (String),
- `estado_orden` (String).

No se sobrescribe `doc.broker.orden_id` para que `/seguimiento` conserve la orden de apertura. Alternativa considerada: un estado `RODANDO`; se descartó porque el usuario pidió conservar `ABIERTA` y el enum actual no lo contempla.

### 6. Respuesta y errores
- Respuesta 200: `{ estado, orden_id, corto_anterior, corto_nuevo, debito_acumulado, pmcc }`.
- 400: id inválido o body inválido; 404: PMCC inexistente; 409: estado distinto de `ABIERTA`; 422: sin candidato, corto vencido/sin OCC, LEAPS sin espacio o regla del ancho incumplida; 502: error de Alpaca.
- Documentar el endpoint en `pmcc.routes.js` con el mismo estilo `@openapi` de las rutas actuales.

## Risks / Trade-offs

- **Datos de cadena ausentes o mercado cerrado** → 422 con mensaje explícito; el flujo se prueba con el mercado abierto, igual que el optimizador.
- **El mid no se llena** → la orden queda `day`; el historial guarda `estado_orden` devuelto por Alpaca y el seguimiento del rol queda fuera de alcance.
- **Se actualiza el documento con la orden aceptada, no llena** → puede existir una ventana con la pata nueva registrada y la orden aún pendiente. Mitigación: registrar `orden_id` y `estado_orden` en `rolls`; no se afirma que el rol esté ejecutado.
- **Fallo de Mongo después de que Alpaca aceptó** → la orden existe pero el documento no se actualiza. Mitigación: guardar inmediatamente después de la respuesta del broker y registrar el error en consola; no se puede garantizar atomicidad entre Alpaca y Mongo.
- **Alpaca puede rechazar el `mleg` por margen o por no reconocer la cobertura** → 502 y documento intacto; se documenta como caso de prueba manual.
- **Ruta sin autenticación** → el proyecto no tiene auth y el alcance prohíbe tocar middleware/otros archivos; se acepta el mismo nivel de exposición que `ejecutar`.

## Migration Plan

- No hay migración de datos: `rolls` es opcional y las PMCC existentes siguen funcionando sin el campo.
- Desplegar con `npm run dev`, correr `npm run test:motor` y probar el flujo nuevo de `request/pmcc.http`.
- Rollback: quitar la ruta y el método del controlador/servicio; los documentos con `rolls` se pueden leer sin problema porque Mongoose ignora campos no declarados si se revierte el modelo.

## Open Questions

Ninguna que cambie los requisitos, el enfoque o las tareas.
