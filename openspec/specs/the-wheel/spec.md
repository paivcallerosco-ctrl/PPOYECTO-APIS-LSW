# Spec: The Wheel

## Purpose
Definir el ciclo de vida, las reglas de transición de estados y la conexión con Alpaca (paper trading) de la estrategia
The Wheel: vender un put asegurado con efectivo (CSP); si lo asignan, quedarse con las acciones y vender calls cubiertas
sobre ellas hasta que las ejerzan. Cada vuelta completa es un ciclo (`ciclo_id`).

Estados de una posición: `BORRADOR` → `ENVIADA` → `ABIERTA` → `ASIGNADA` (put) | `CERRADA` (call ejercida o acciones
vendidas) | `EXPIRADA` | `RECOMPRADA` (opción recomprada antes de vencer); `CANCELADA` si la orden de apertura no se llenó.

## Requirements

### Requirement: Análisis sin guardar
El sistema SHALL calcular para un put o una call (`POST /estrategias/wheel/analizar`) la delta y la theta (Black-Scholes),
el capital asegurado, el ingreso por prima, el rendimiento anualizado, la probabilidad de asignación (|delta|) y el punto
de equilibrio (put: strike − prima; call: precio − prima). SHALL responder 400 si `tipo_operacion` no es
`CASH_SECURED_PUT` o `COVERED_CALL`, si el vencimiento no es futuro o si la volatilidad no está entre 0 y 5.

#### Scenario: Put asegurado de referencia
- **WHEN** el usuario analiza un put AAPL strike 330, prima 4.15, 1 contrato, precio 345
- **THEN** el sistema responde 200 con `capital_asegurado` 33000, `ingreso_prima_total` 415 y `punto_equilibrio` 325.85.

### Requirement: Crear posiciones
El sistema SHALL guardar un put en `BORRADOR` (la prima es opcional) y abrir un ciclo nuevo si no se manda `ciclo_id`.
Con `simulacion: true` SHALL guardarlo `ABIERTA` sin pasar por Alpaca, y entonces la prima es obligatoria.
Una call cubierta SHALL exigir el `ciclo_id` de unas ACCIONES abiertas, cubrirlas completas (mismos contratos), no tener otra
call abierta en el ciclo y un strike mayor o igual al costo base.

#### Scenario: Call con strike menor al costo base
- **WHEN** el usuario crea una call de strike 145 en un ciclo con costo base 148.58
- **THEN** el sistema responde 400 y no la guarda.

### Requirement: Ejecutar en Alpaca sin duplicar órdenes
`POST /estrategias/wheel/{id}/ejecutar` SHALL mandar una orden límite de venta (`time_in_force: day`) de una posición en
`BORRADOR` o `ABIERTA` sin orden, con el precio que se mande (número, `BID` o `MID`), la prima de la posición o el MID de la
cadena. Antes de enviar SHALL revisar el poder de compra (put) o que existan las acciones en Alpaca (call), y responder 422
si no alcanza. SHALL apartar la posición con una actualización atómica antes de llamar a Alpaca y mandar
`client_order_id = wheel-{id}-abrir`, de modo que nunca se manden dos órdenes por la misma posición.

#### Scenario: Dos peticiones al mismo tiempo
- **WHEN** llegan dos `POST /ejecutar` simultáneos para la misma posición
- **THEN** se manda UNA sola orden a Alpaca y la otra petición recibe 409.

#### Scenario: Respuesta perdida
- **WHEN** Alpaca rechaza la orden porque el `client_order_id` ya existe (la primera sí llegó)
- **THEN** el sistema recupera esa orden por su `client_order_id` y la guarda, sin mandar otra.

### Requirement: Seguimiento de órdenes
`GET /estrategias/wheel/{id}/seguimiento` SHALL consultar la orden en Alpaca: `filled` → `ABIERTA` con la prima real de
ejecución; `canceled`, `expired` o `rejected` sin llenar → `CANCELADA`; con llenado parcial → `ABIERTA` por los contratos
llenados. Si la posición está `ABIERTA` y tiene una operación de cerrar o rolar `PENDIENTE`, SHALL consultar esa orden.

### Requirement: Transición de CSP a Acciones
El sistema SHALL crear automáticamente una posición de tipo "ACCIONES" cuando un Cash-Secured Put (CSP) sea asignado,
calculando el costo base ajustado (Strike - Prima).

#### Scenario: Asignación de un Put
- **WHEN** el usuario ejecuta la acción "ASIGNAR" sobre un CSP abierto
- **THEN** el sistema cambia el estado del Put a "ASIGNADA" y crea una nueva posición de ACCIONES con el costo_base_ajustado.

### Requirement: Cierre Consistente
El sistema SHALL cerrar las acciones subyacentes de un ciclo cuando el Covered Call de ese mismo ciclo sea ejercido,
usando una transacción de base de datos.

#### Scenario: Ejercicio del Covered Call
- **WHEN** el usuario ejecuta la acción "EJERCER" sobre un Covered Call
- **THEN** el sistema cambia el Call a "CERRADA" y también cierra las ACCIONES vinculadas al mismo `ciclo_id`.

### Requirement: Avanzar solo posiciones abiertas
`PUT /estrategias/wheel/{id}/avanzar` SHALL aceptar `ASIGNAR` (put), `EJERCER` (call) y `EXPIRAR` (ambas) solo sobre
posiciones `ABIERTA`; en `BORRADOR` o `ENVIADA` SHALL responder 409. Si había una operación de cerrar o rolar pendiente,
SHALL marcarla `CANCELADA`.

### Requirement: Detectar asignaciones y expiraciones en Alpaca
`GET /estrategias/wheel/detectar` SHALL leer las actividades de la cuenta (`OPASN` = asignación, `OPEXP` = expiración) y
decir, sin cambiar nada, qué acción le toca a cada opción `ABIERTA` que se mandó a Alpaca. `POST /estrategias/wheel/detectar`
SHALL aplicar `avanzar` a cada evento encontrado.

#### Scenario: Put asignado
- **WHEN** Alpaca reporta `OPASN` para el símbolo OCC de un put abierto
- **THEN** el GET propone `ASIGNAR` y el POST deja el put `ASIGNADA` con sus ACCIONES creadas.

### Requirement: Cerrar antes del vencimiento
`POST /estrategias/wheel/{id}/cerrar` SHALL recomprar una opción `ABIERTA` con una orden límite `buy_to_close` (precio:
número, `MID` por defecto o `ASK`). La posición SHALL seguir `ABIERTA` hasta que la orden se llene; entonces pasa a
`RECOMPRADA` con `prima_recompra` y su ganancia es (prima − recompra) × 100 × contratos. Una posición simulada SHALL
recomprarse directo con el `precio_limite` que se mande. SHALL responder 409 si ya hay una operación pendiente.

#### Scenario: Recompra simulada
- **WHEN** el usuario cierra a 0.70 un put simulado vendido a 1.42
- **THEN** la posición queda `RECOMPRADA` con ganancia realizada de 72.

### Requirement: Rolar
`POST /estrategias/wheel/{id}/rolar` SHALL recomprar la opción actual y vender otra en UNA orden `mleg`
(`buy_to_close` + `sell_to_open`). El contrato nuevo SHALL vencer después del actual; en un put SHALL tener strike menor o
igual al actual y estar fuera del dinero; en una call SHALL tener strike mayor o igual al costo base y estar fuera del dinero.
Sin strike, SHALL escoger delta ≈ 0.30 (0.15-0.40) a 30-45 días con spread ≤ 20%. SHALL rechazar con 422 un rol que cueste
dinero (débito) salvo `permitir_debito: true`. Al llenarse, la opción vieja SHALL quedar `RECOMPRADA` y se SHALL crear la
nueva `ABIERTA` en el mismo `ciclo_id`, con la orden del rol como su orden en Alpaca.

#### Scenario: Rol de un put con crédito
- **WHEN** el put 330 cuesta 2.00 recomprarlo y el put 320 a 38 días (delta 0.29) se vende en 4.00
- **THEN** se manda una orden mleg con `limit_price` −2.00 (crédito) y la posición no cambia hasta que se llene.

### Requirement: P/L y costo base
El resumen del ciclo SHALL reportar el P/L realizado = primas netas de las opciones terminadas (asignadas, expiradas,
ejercidas o recompradas, estas menos su recompra) + (strike de la call − strike del put) × 100 × contratos cuando las acciones
se vendieron. El costo base de las acciones SHALL ser: strike del put asignado − su prima − lo que dejaron los puts rolados
− las primas netas de las calls cobradas.

#### Scenario: Ciclo completo
- **WHEN** un put 150 @1.42 se asigna y una call 155 @2.00 se ejerce
- **THEN** el P/L realizado es 842.

### Requirement: Estado en vivo y regla del 50%
`GET /estrategias/wheel/ciclos/{ciclo_id}/vivo` SHALL calcular el P/L con el precio de hoy, contando cada pérdida una sola vez,
e informar por opción abierta el porcentaje de la prima ya ganado. Con 50% o más SHALL sugerir cerrarla.

### Requirement: Sincronizar con Alpaca
`GET /estrategias/wheel/sincronizar` SHALL comparar, sin cambiar nada, las posiciones mandadas a Alpaca contra las de la cuenta
y separar en `solo_en_api` lo que nunca se mandó (pruebas o simulaciones), con una sugerencia para cada diferencia.

### Requirement: Recomendación
`GET /recomendaciones?estrategia=wheel` SHALL proponer hasta 5 empresas con su put real (delta ≈ 0.30, 30-45 días, que quepa
en el poder de compra), descartando las de volatilidad mayor a 80%, noticias fuertes o negativas y tendencia bajista fuerte
(ADX ≥ 25), y ordenarlas por rendimiento anualizado ajustado por noticias y técnico.