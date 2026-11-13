# Spec: Coberturas (Protective Put y Collar)

## Purpose
Proteger acciones que el usuario ya tiene: comprar un put (Protective Put) o comprar un put y vender una call (Collar) para pagar parte
del seguro. Sigue el mismo flujo que las estrategias: analizar → guardar en BORRADOR → ejecutar en Alpaca → seguimiento.
Código: `services/coberturas.service.js`, `models/Cobertura.js`, `routes/coberturas.routes.js`.

## Requirements

### Requirement: Analizar sin guardar
`POST /protective-put/analizar` y `POST /collar-spread/analizar` SHALL cotizar los contratos en la cadena de Alpaca y regresar el costo
neto (positivo = pagas, negativo = crédito), el piso (strike del put), el techo (strike de la call, solo collar), la pérdida máxima, la
ganancia máxima (null = ilimitada en el protective put), el breakeven y avisos. No SHALL guardar ni mandar nada.

#### Scenario: Collar de referencia
- **WHEN** se analiza un collar 320/370 sobre 100 acciones compradas a 340, con el put a 5.00 y la call a 3.00
- **THEN** el costo neto es 2.00 por acción, la pérdida máxima 2,200 y la ganancia máxima 2,800.

### Requirement: Validaciones
`cantidad_acciones` SHALL ser múltiplo de 100 (1 contrato = 100 acciones); en un collar `strike_call` SHALL ser mayor que `strike_put`; el
vencimiento SHALL ser futuro. Si falla, 400. Un contrato que no existe en la cadena SHALL dar 404 y uno sin bid/ask, 422.

#### Scenario: Cantidad que no cubre contratos completos
- **WHEN** el usuario pide cubrir 150 acciones
- **THEN** el sistema responde 400 y no consulta a Alpaca.

### Requirement: Guardar en BORRADOR
`POST /protective-put` y `POST /collar-spread` SHALL guardar la cobertura en BORRADOR con su análisis y piernas, sin mandar la orden.
SHALL pedir token (ver spec autenticacion).

### Requirement: Ejecutar con orden límite y sin duplicar
`POST /coberturas/{id}/ejecutar` SHALL volver a cotizar, exigir que las acciones estén en Alpaca (422 si no), revisar que alcance el poder
de compra cuando hay débito y mandar una orden LÍMITE (MID por defecto, `ASK` o un número): un put sencillo `buy_to_open` en el
protective put o una orden `mleg` (put `buy_to_open` + call `sell_to_open`) en el collar. SHALL usar el candado y el `client_order_id`
`cobertura-{id}-abrir` (ver spec ejecucion-ordenes).

### Requirement: Seguimiento y borrado
`GET /coberturas/{id}/seguimiento` SHALL pasar la cobertura a ABIERTA cuando la orden se llena (con el precio de ejecución), a CANCELADA si
se cancela, expira o se rechaza sin llenarse, y a ABIERTA por los contratos llenados si fue parcial. `DELETE /coberturas/{id}` SHALL
permitirse solo en BORRADOR o CANCELADA (409 en otro estado).
