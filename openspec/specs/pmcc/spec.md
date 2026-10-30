# Spec: PMCC (Poor Man's Covered Call)

## Purpose
Definir el comportamiento de la estrategia PMCC, que utiliza un LEAPS (Call a largo plazo) como sustituto de las acciones, y un Call a corto plazo para generar ingresos.

## Requirements

### Requirement: Validación de Vencimientos
El sistema SHALL validar que el Call largo (LEAPS) tenga un vencimiento posterior al Call corto (Short Call). Si el vencimiento del LEAPS es menor o igual, el sistema SHALL rechazar la operación con un error 400.

#### Scenario: Vencimientos invertidos
- **WHEN** el usuario envía un request donde la `fecha_vencimiento` del LEAPS es anterior a la del Call corto
- **THEN** el sistema responde con un status 400 y un mensaje indicando que el LEAPS debe vencer después del Call corto.

### Requirement: Optimización de Strikes
El sistema SHALL proveer un endpoint de optimización que busque el LEAPS con Delta mayor a 0.70 y el Call corto con Delta cercano a 0.30 para maximizar la prima neta cobrada.

#### Scenario: Optimización exitosa
- **WHEN** el usuario envía un ticker válido y un rango de vencimientos al endpoint `/optimizar`
- **THEN** el sistema devuelve la combinación de strikes y vencimientos que genera el mejor crédito neto.