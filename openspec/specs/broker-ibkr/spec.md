# Spec: Broker Interactive Brokers (x-broker: ibkr)

## Purpose
Poder usar Interactive Brokers (cuenta paper) en lugar de Alpaca en cualquier ruta, sin cambiar los servicios de las estrategias.
El adaptador `services/brokers/ibkr.adapter.js` tiene las mismas 12 funciones que `alpaca.adapter.js`, recibe y regresa los datos
con la forma de Alpaca y por dentro habla con el Client Portal Gateway de IBKR (Web API v1). Webull queda documentado sin
implementar (su OpenAPI pide un teléfono de EE. UU.).

## Requirements

### Requirement: Selección del broker
La cabecera `x-broker: ibkr` SHALL hacer que `getBroker()` regrese el adaptador de IBKR. Las respuestas que muestran el broker
SHALL decir `ibkr`. Un valor fuera de `alpaca | webull | ibkr` SHALL dar 400.

#### Scenario: Cuenta con IBKR
- **WHEN** se pide `GET /account` con `x-broker: ibkr`
- **THEN** responde 200 con `broker: "ibkr"`, `poder_compra` (buyingpower) y `efectivo` (totalcashvalue).

### Requirement: Configuración y sesión
Sin `IBKR_ACCOUNT_ID` todas las funciones SHALL responder 503 "IBKR no está configurado" sin llamar al gateway. Gateway apagado o
sin sesión iniciada (401) SHALL dar 503 con el paso a seguir. El certificado autofirmado SHALL aceptarse solo si el gateway está
en localhost.

### Requirement: Solo cuentas paper
`enviarOrden` SHALL responder 403 sin mandar nada si la cuenta no empieza con `DU`, salvo `IBKR_PERMITIR_REAL=true`.

#### Scenario: Cuenta real
- **WHEN** `IBKR_ACCOUNT_ID=U7654321` y se ejecuta una posición
- **THEN** responde 403 y el gateway no recibe ninguna petición.

### Requirement: Traducción de órdenes
Una orden de una pata SHALL mandarse con el `conid` del contrato (OCC → conid por `/iserver/secdef/search` e `/info`). Una orden
`mleg` SHALL mandarse como combo `conidex = 28812380;;;conid/ratio,...` con la venta en negativo. El `client_order_id` SHALL ir en
`cOID` y recuperarse por `order_ref`. Las preguntas de confirmación de IBKR SHALL confirmarse y regresarse en `avisos`.
Los status SHALL traducirse: Filled → filled, Cancelled → canceled, Inactive → rejected, Submitted → new, PreSubmitted → pending_new.

#### Scenario: Venta de put del Wheel
- **WHEN** se ejecuta un put del Wheel con `x-broker: ibkr`
- **THEN** el gateway recibe `{ conid, side: "SELL", orderType: "LMT", price, quantity, tif: "DAY", cOID: "wheel-{id}-abrir" }`
  y `/seguimiento` con `x-broker: ibkr` marca la posición ABIERTA cuando IBKR reporta Filled.

### Requirement: Market data
`obtenerCadena` SHALL regresar `{ snapshots: { OCC: { latestQuote: { bp, ap }, latestTrade, greeks, impliedVolatility } } }` usando
los campos 31, 84, 86, 7308–7311 y 7633 (IV en porcentaje → decimal), repitiendo el snapshot por el pre-flight y limitando a
`IBKR_MAX_STRIKES` strikes por mes (los más cercanos al spot). Noticias y asignaciones/expiraciones SHALL responder 501.

## Sin verificar contra IBKR real
Formato exacto de la IV, comportamiento de `cOID` repetido, lista completa de status, formato de `expiry` en posiciones, signo del
precio en combos (se asume el de Alpaca: positivo = débito) y el body `{ orders: [...] }`.

## Broker guardado en la posición
Al mandar una orden, la posición SHALL guardar `broker.nombre` (ALPACA, IBKR o WEBULL). `/seguimiento`, `/cerrar` y `/rolar` SHALL usar
ese broker aunque no venga `x-broker`; si la cabecera pide otro, SHALL responder 409. `/sincronizar` y `/detectar` SHALL comparar solo las
posiciones del broker de la petición. Posiciones viejas sin nombre cuentan como Alpaca. Aplica a Wheel, PMCC, Ratio Spread y Coberturas.

#### Scenario: Seguimiento sin cabecera
- **WHEN** un put se ejecutó con `x-broker: ibkr` y luego se pide `/seguimiento` sin cabecera
- **THEN** se consulta IBKR (no Alpaca) y la posición queda ABIERTA al llenarse.
