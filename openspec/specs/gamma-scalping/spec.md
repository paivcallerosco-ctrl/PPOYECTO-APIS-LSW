# Spec: Gamma Scalping

## Purpose
Definir el comportamiento del endpoint que calcula las acciones necesarias para mantener una posición Delta-Neutral.

## Requirements

### Requirement: Cálculo de Acciones de Cobertura
El sistema SHALL calcular el número de acciones necesarias para neutralizar el Delta, multiplicando el Delta neto por 100 (tamaño del contrato).

#### Scenario: Cálculo exitoso
- **WHEN** el usuario envía un análisis válido de Gamma Scalping
- **THEN** el sistema devuelve el campo `acciones_requeridas_para_delta_neutral` redondeado al entero más cercano.

### Requirement: Manejo de Errores
El sistema SHALL responder con un error 400 (Bad Request) si el cuerpo de la petición está vacío o si el mercado no está definido.

#### Scenario: Cuerpo vacío
- **WHEN** el usuario envía una petición sin body
- **THEN** el sistema devuelve un status 400 con un mensaje indicando que el mercado o los datos son inválidos.