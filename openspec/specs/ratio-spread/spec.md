# Spec: Ratio Spread / Backspread

## Purpose
Definir el comportamiento del endpoint que calcula y analiza estrategias de Ratio Spread y Backspread, validando los strikes y devolviendo las métricas de riesgo.

## Requirements

### Requirement: Validación de Strikes
El sistema SHALL validar que para las opciones CALL, el strike K1 sea menor que K2. Para las opciones PUT, K1 SHALL ser mayor que K2. Si la validación falla, el sistema SHALL responder con un error 400.

#### Scenario: Call con strikes invertidos
- **WHEN** el usuario envía un request con `tipo: "CALL"`, `k1: 120` y `k2: 100`
- **THEN** el sistema responde con status 400 y un mensaje de error indicando que K1 debe ser menor que K2.

#### Scenario: Put con strikes válidos
- **WHEN** el usuario envía un request con `tipo: "PUT"`, `k1: 100` y `k2: 90`
- **THEN** el sistema procesa el análisis y responde con status 200.

### Requirement: Cálculo de Griegas Netas
El sistema SHALL calcular las Griegas netas (Delta, Gamma, Vega, Theta) sumando las contribuciones de cada pierna, considerando la acción (compra/venta) y la cantidad.

#### Scenario: Backspread de Calls
- **WHEN** se analiza un Backspread de Calls (Venta 1x K1, Compra 2x K2)
- **THEN** el sistema devuelve un objeto `griegas_netas` con los valores calculados usando el modelo de Black-Scholes.