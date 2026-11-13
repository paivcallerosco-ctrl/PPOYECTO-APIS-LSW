# Spec: Envío de órdenes sin duplicar

## Purpose
Que ninguna estrategia mande dos órdenes reales por la misma operación aunque lleguen dos peticiones al mismo tiempo (doble clic,
reintento del navegador) o se pierda la respuesta de Alpaca. Lo comparten The Wheel (ejecutar, cerrar, rolar), PMCC (ejecutar, rolar),
Ratio Spread (ejecutar) y Coberturas (ejecutar). Código: `services/ordenSegura.service.js`.

## Requirements

### Requirement: Candado atómico
Antes de llamar al broker, el sistema SHALL apartar el documento con una sola actualización atómica de MongoDB (`findOneAndUpdate` que solo
aplica si nadie lo apartó y el documento sigue en el mismo estado). La petición que no lo logre SHALL recibir 409 sin mandar nada. El
candado SHALL quitarse siempre al terminar (bien o mal) y vencer solo a los 2 minutos si el proceso se cae.

#### Scenario: Doble clic
- **WHEN** llegan dos `POST /ejecutar` simultáneos para la misma posición
- **THEN** se manda UNA orden a Alpaca y la otra petición recibe 409.

### Requirement: client_order_id fijo
Cada orden SHALL llevar un `client_order_id` que identifica la operación (`wheel-{id}-abrir`, `pmcc-{id}-abrir`, `pmcc-{id}-rolar-{n}`,
`ratio-{id}-abrir-{intento}`, `cobertura-{id}-abrir`, `wheel-{id}-cerrar-{n}`, `wheel-{id}-rolar-{n}`). Si Alpaca responde que ese id ya
existe, el sistema SHALL recuperar la orden original con `GET /v2/orders:by_client_order_id` y guardarla en vez de mandar otra.

#### Scenario: Respuesta perdida
- **WHEN** la primera orden sí llegó a Alpaca pero la respuesta se perdió y el usuario reintenta
- **THEN** Alpaca rechaza el id repetido y el sistema guarda la orden que ya existía.

### Requirement: Errores del broker
Mercado cerrado SHALL dar 400; rechazos por la cuenta (fondos, acciones, permisos) 422 (Ratio Spread convierte el de patas descubiertas
en 400 con la explicación y regresa la posición a BORRADOR); Alpaca sin llaves 503; cualquier otro rechazo 502.

### Requirement: Broker de la orden
Al mandar una orden, la posición SHALL guardar en `broker.nombre` el broker que la recibió (ALPACA, IBKR o WEBULL, según `x-broker`).
Las operaciones sobre esa orden (seguimiento, cerrar, rolar) SHALL ir a ese broker aunque la petición no traiga `x-broker`; si la trae
con otro broker, SHALL responder 409. Ver `services/brokers/index.js` (`getBrokerDeOrden`).

#### Scenario: Seguimiento con la cabecera equivocada
- **WHEN** una orden se mandó a IBKR y se pide `/seguimiento` con `x-broker: alpaca`
- **THEN** responde 409 y no consulta a ningún broker.
