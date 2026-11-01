# Spec: Gamma Scalping

## Purpose
Definir el comportamiento de la estrategia de Gamma Scalping: comprar opciones (largo gamma, normalmente un straddle en el dinero),
cubrir la delta con acciones y rebalancear. Gana si la volatilidad realizada supera a la implícita pagada; su costo es el theta.

## Requirements

### Requirement: Cálculo de Acciones de Cobertura
El sistema SHALL calcular el número de acciones necesarias para neutralizar el Delta, multiplicando el Delta neto por 100 (tamaño del contrato) y cambiando el signo.

#### Scenario: Cálculo exitoso
- **WHEN** el usuario envía un análisis válido de Gamma Scalping
- **THEN** el sistema devuelve el campo `acciones_requeridas_para_delta_neutral` redondeado al entero más cercano.

#### Scenario: Caso de referencia
- **WHEN** el usuario analiza un straddle K=100 con S=100, T=0.25, r=0.05 y volatilidad 0.30
- **THEN** el sistema indica vender 13 acciones, con gamma neta 0.0525 y theta neta −0.065 por día.

### Requirement: Estructuras soportadas
El sistema SHALL aceptar las estructuras `LEG` (una pierna), `STRADDLE` (call y put en el mismo strike) y `STRANGLE` (`strike_put` menor que `strike_call`).
Si no se indica `estructura`, SHALL usar `STRADDLE`, o `LEG` cuando el cuerpo trae `tipo_opcion`.

#### Scenario: Strangle inválido
- **WHEN** el usuario envía un STRANGLE con `strike_put` mayor o igual a `strike_call`
- **THEN** el sistema devuelve un status 400.

### Requirement: Perfil de gamma
El análisis SHALL incluir el movimiento diario de equilibrio (lo que debe moverse la acción para que la gamma pague el theta de un día hábil),
la volatilidad de equilibrio, la gamma en dólares por 1% de movimiento, el P/L de gamma por movimiento, una tabla de P/L esperado
por volatilidad realizada y los precios en los que la delta total sale del umbral de rebalanceo.

#### Scenario: Equilibrio coherente
- **WHEN** la posición tiene gamma positiva y theta negativa
- **THEN** `volatilidad_equilibrio` es cercana a la volatilidad implícita pagada.

### Requirement: Simulación de la cobertura
El análisis SHALL incluir una simulación Monte Carlo reproducible (misma semilla, mismo resultado) de la cobertura con rebalanceo por umbral y costos,
con volatilidades realizadas de 0.8, 1.0 y 1.25 veces la implícita, o con la que mande el usuario en `volatilidad_realizada`.

#### Scenario: Más volatilidad, más ganancia
- **WHEN** la volatilidad realizada supuesta aumenta
- **THEN** el P/L medio y la probabilidad de ganancia no disminuyen.

### Requirement: Posición abierta, seguimiento y ajuste
El sistema SHALL permitir guardar la posición como `BORRADOR` o, con `abrir: true`, como `ABIERTA` con la cobertura inicial registrada.
`GET /:id/seguimiento` SHALL revaluar la posición con el precio actual (el enviado o el de Alpaca) y devolver la delta total, las acciones a operar y el P/L separado en opciones, acciones y costos.
`POST /:id/ajustar` SHALL rebalancear solo si la delta total supera el umbral (o con `forzar`), calcular el P/L en el servidor y registrar el ajuste.

#### Scenario: Delta dentro de la banda
- **WHEN** el usuario pide ajustar y la delta total está dentro del umbral
- **THEN** el sistema responde `rebalanceado: false` y no modifica la posición.

#### Scenario: Posición no abierta
- **WHEN** el usuario pide seguimiento o ajuste de una posición en BORRADOR
- **THEN** el sistema devuelve un status 409.

### Requirement: Recomendación automática
`GET /recomendaciones` SHALL incluir `gamma_scalping` con las 5 mejores empresas, sin parámetros, calificadas por ventaja de volatilidad (HV contra IV),
backtest de la cobertura con los últimos días reales, spread de las opciones, tendencia de la volatilidad y liquidez.
Cada empresa SHALL traer el contrato (straddle ATM), la cobertura inicial y un `body_para_guardar` válido para `POST /estrategias/gamma-scalping`.
SHALL descartar las acciones cuyas opciones tengan spread mayor a 20% o cuyo straddle no quepa en el poder de compra.

#### Scenario: Sin ventaja
- **WHEN** la IV pagada es mayor o igual a la volatilidad realizada
- **THEN** la empresa se marca `con_ventaja: false` y el motivo trae una advertencia.

### Requirement: Manejo de Errores
El sistema SHALL responder con un error 400 (Bad Request) si el cuerpo de la petición está vacío o si el mercado no está definido.

#### Scenario: Cuerpo vacío
- **WHEN** el usuario envía una petición sin body
- **THEN** el sistema devuelve un status 400 con un mensaje indicando que el mercado o los datos son inválidos.
