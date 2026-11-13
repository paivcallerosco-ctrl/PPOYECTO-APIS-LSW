# Spec: Motor cuantitativo F0

## Purpose
Valuar opciones europeas y americanas y medir su riesgo con implementación propia (sin librerías financieras): Black-Scholes
con dividendos, griegas, árbol binomial CRR, volatilidad implícita y análisis de posiciones de varias piernas. Es la base que
usan todas las estrategias (Wheel, PMCC, Ratio Spread, Gamma Scalping, Coberturas). Código: `src/api/v1/quant/`.

## Requirements

### Requirement: Black-Scholes con dividendos
El sistema SHALL calcular el precio de un CALL o PUT con Black-Scholes-Merton usando precio del subyacente, strike, tiempo en años,
tasa libre de riesgo, volatilidad y rendimiento por dividendos `q` (0 por defecto). El precio SHALL cumplir la paridad put-call
`C − P = S·e^(−qT) − K·e^(−rT)` y nunca ser negativo.

#### Scenario: Call de referencia
- **WHEN** se valúa un CALL con S = 100, K = 100, T = 1, r = 0.05, σ = 0.20, q = 0
- **THEN** el precio es 10.4506 y la delta 0.6368.

### Requirement: Griegas
El sistema SHALL calcular delta, gamma, theta (por día), vega (por 1 punto de volatilidad) y rho. La delta de un call SHALL estar en
(0, 1) y la de un put en (−1, 0); gamma y vega SHALL ser iguales en call y put del mismo strike.

### Requirement: Árbol binomial CRR
El sistema SHALL valuar con un árbol Cox-Ross-Rubinstein de 10 a 2000 pasos (200 por defecto), europeo o americano. Si la
probabilidad neutral al riesgo queda fuera de [0, 1], SHALL responder 400 con la sugerencia de subir la volatilidad o los pasos.

#### Scenario: Convergencia
- **WHEN** se valúa el call de referencia con 200 pasos (europeo)
- **THEN** la diferencia contra Black-Scholes es menor a 0.01.

### Requirement: POST /quant/valuar
`POST /quant/valuar` SHALL regresar Black-Scholes, binomial, su diferencia y las griegas; SHALL guardar la valuación en MongoDB
y, si viene `ticker`, dos filas en `resultados_valuacion` de Supabase (`BLACK_SCHOLES` y `BINOMIAL`). Si Supabase falla, la valuación
SHALL regresarse igual con `resultados_valuacion.guardado = false` y el motivo. Entradas inválidas (tipo, precio, strike, pasos,
vencimiento pasado o volatilidad ≤ 0) SHALL dar 400 sin guardar nada.

### Requirement: Volatilidad implícita
`POST /quant/iv` SHALL obtener la volatilidad implícita con Newton-Raphson (tolerancia 1e-8, máximo 100 iteraciones) y compararla
contra la que da el árbol binomial. Si el precio de mercado está fuera de los límites sin arbitraje, SHALL responder 400 porque no
existe volatilidad implícita. El resultado SHALL guardarse en MongoDB (`resultados_iv`).

#### Scenario: Recuperar la volatilidad
- **WHEN** el precio de mercado es el precio Black-Scholes calculado con σ = 0.20
- **THEN** la volatilidad implícita es 0.20 y `convergio` es true.

### Requirement: Posiciones de varias piernas
`GET /metrics` y `POST /payoff-matrix` SHALL valuar cualquier combinación de piernas (COMPRA/VENTA, CALL/PUT, cantidad entera ≥ 1)
y regresar crédito o débito neto, griegas netas, ganancia y pérdida máximas (o si son ilimitadas), breakevens (por bisección) y la
matriz de P/L por precio y días o por precio y volatilidad. Una pierna inválida SHALL dar 400 con el número de pierna.

### Requirement: Volatilidad realizada
El sistema SHALL calcular la volatilidad realizada anualizada (252 días hábiles) de cierre a cierre y la de Parkinson (máximos y
mínimos), y regresar null cuando hay menos datos que el mínimo. La usan Gamma Scalping y las recomendaciones.
