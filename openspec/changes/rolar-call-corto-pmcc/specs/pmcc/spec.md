# Spec Delta

## ADDED Requirements

### Requirement: Rol solo de PMCC ABIERTA
El sistema SHALL permitir rolar el call corto únicamente cuando la PMCC está en estado `ABIERTA` y SHALL responder 409 en cualquier otro estado sin enviar ninguna orden. SHALL validar el identificador (400 si no es ObjectId, 404 si no existe) y SHALL responder 422 si falta la pata corta o su símbolo OCC, o si la pata corta ya venció.

#### Scenario: PMCC abierta
- **WHEN** el usuario envía `POST /estrategias/pmcc/:id/rolar` para una PMCC en `ABIERTA`
- **THEN** el sistema elige un nuevo corto y envía la orden de rol

#### Scenario: PMCC en otro estado
- **WHEN** el usuario rola una PMCC en `BORRADOR`, `ENVIADA`, `PARCIAL`, `CERRADA`, `EXPIRADA`, `CANCELADA` o `RECHAZADA`
- **THEN** el sistema responde 409 y no envía ninguna orden a Alpaca

#### Scenario: Identificador inválido o inexistente
- **WHEN** el id no es un ObjectId válido o no corresponde a ninguna PMCC
- **THEN** el sistema responde 400 o 404, respectivamente

#### Scenario: Corto vencido o sin símbolo OCC
- **WHEN** la pata corta de la PMCC ya venció o no tiene símbolo OCC
- **THEN** el sistema responde 422 y no envía ninguna orden

### Requirement: Selección del nuevo call corto
El sistema SHALL elegir el nuevo call corto de la cadena real de Alpaca entre los contratos con precio, delta entre 0.15 y 0.40 (el más cercano a 0.30), vencimiento entre 30 y 45 días (el más cercano a 35 días), strike mayor al precio del subyacente, spread bid-ask de 15% o menos y vencimiento anterior al de la LEAPS. SHALL responder 422 sin enviar orden si no existe un candidato que cumpla.

#### Scenario: Varias deltas elegibles
- **WHEN** hay un candidato con delta 0.28 y otro con 0.35 en la ventana de vencimiento
- **THEN** el sistema elige el de delta 0.28 por estar más cerca de 0.30

#### Scenario: Sin candidatos
- **WHEN** ningún contrato de la ventana tiene precio, delta, spread y strike válidos
- **THEN** el sistema responde 422 explicando que no hay candidatos para el nuevo corto

#### Scenario: Vencimiento de la LEAPS más corto que la ventana
- **WHEN** la LEAPS vence antes que cualquier candidato de 30 a 45 días
- **THEN** el sistema responde 422 y no envía ninguna orden

### Requirement: Regla del débito acumulado
El sistema SHALL calcular el débito acumulado como el débito previo (`doc.analisis.debito_neto`; si no existe, `prima_leaps_original − prima_corto_original`) más `costo_recompra_corto_actual − prima_nuevo_corto`. SHALL rechazar con 422 si `k_short_nuevo − k_leaps` es menor o igual a ese débito. La LEAPS no SHALL modificarse.

#### Scenario: Rol posterior conserva lo acumulado
- **WHEN** el débito previo guardado es 94, recomprar el corto actual cuesta 4 y el nuevo corto se vende en 3
- **THEN** el débito acumulado pasa a 95 y el segundo rol no recalcula desde la prima corta original

#### Scenario: Rol que cumple la regla
- **WHEN** la LEAPS original costó 100, el corto original se vendió en 5, recomprarlo cuesta 3, el nuevo corto se vende en 4 y el ancho con el nuevo strike es 120
- **THEN** el débito acumulado es 94 y el rol se acepta porque 120 > 94

#### Scenario: Rol que incumple la regla
- **WHEN** con el mismo débito acumulado de 94 el nuevo strike deja un ancho de 90
- **THEN** el sistema responde 422 indicando que el ancho debe ser mayor al débito acumulado

### Requirement: Orden mleg del rol
El sistema SHALL enviar una sola orden `mleg` a Alpaca paper, tipo `limit`, `time_in_force: day`, con dos piernas: `buy_to_close` del corto actual y `sell_to_open` del nuevo corto. El `limit_price` SHALL ser `mid_corto_actual − mid_nuevo_corto`, con la convención de Alpaca: positivo para débito y negativo para crédito.

#### Scenario: Roll con crédito
- **WHEN** el mid del nuevo corto es 4.00 y el mid del corto actual es 1.50
- **THEN** la orden mleg se envía con `limit_price` 2.50 negativo

#### Scenario: Roll con débito
- **WHEN** el mid del nuevo corto es 1.50 y el mid del corto actual es 4.00
- **THEN** la orden mleg se envía con `limit_price` 2.50 positivo

### Requirement: Fallo de Alpaca en el rol
El sistema SHALL responder 502 y conservar sin cambios la pata corta y el estado de la PMCC cuando Alpaca rechaza la orden de rol.

#### Scenario: Alpaca rechaza la orden
- **WHEN** Alpaca responde con error a la orden de rol
- **THEN** el sistema responde 502 y la PMCC conserva su pata corta y su estado anteriores

### Requirement: Persistencia y respuesta del rol
Cuando Alpaca acepta la orden, el sistema SHALL reemplazar la pata `VENTA` del mismo documento con el nuevo strike, vencimiento, T, prima de mercado, prima de modelo, símbolo OCC y griegas; SHALL conservar el estado `ABIERTA`; y SHALL agregar una entrada al arreglo `rolls` con fecha, strike y vencimiento del corto anterior y del nuevo, costo de recompra, prima nueva, débito acumulado y `orden_id` de Alpaca. La respuesta SHALL incluir la PMCC actualizada y el resumen del rol.

#### Scenario: Rol aceptado
- **WHEN** Alpaca acepta la orden de rol
- **THEN** el sistema responde 200 con la pata corta actualizada, el estado `ABIERTA`, la nueva entrada en `rolls` y el `orden_id` de Alpaca

#### Scenario: Historial acumulado
- **WHEN** se rola por segunda vez la misma PMCC
- **THEN** el arreglo `rolls` conserva la entrada del rol anterior y agrega la nueva
