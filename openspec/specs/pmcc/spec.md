# Spec: PMCC (Poor Man's Covered Call)

## Purpose
Definir el comportamiento actual en producción de la estrategia PMCC: un call LEAPS comprado en el dinero (sustituto de 100 acciones) y un call corto vendido fuera del dinero para cobrar prima. Cubre el análisis, el guardado, la ejecución en Alpaca paper, el seguimiento de la orden, el optimizador de strikes y las recomendaciones de empresas.

Endpoints: `POST /api/v1/estrategias/pmcc/analizar`, `POST /api/v1/estrategias/pmcc`, `POST /api/v1/estrategias/pmcc/:id/ejecutar`, `GET /api/v1/estrategias/pmcc/:id/seguimiento`, `POST /api/v1/estrategias/pmcc/optimizar` y `GET /api/v1/recomendaciones`.

## Requirements

### Requirement: Datos obligatorios del análisis
El sistema SHALL rechazar con 400 un análisis sin `ticker`, `k_leaps` o `k_short`, con `precio_subyacente` menor o igual a 0, o con strikes que no sean números.

#### Scenario: Falta un strike
- **WHEN** el usuario envía `POST /estrategias/pmcc/analizar` sin `k_short`
- **THEN** el sistema responde 400 con el mensaje "Se requieren ticker, k_leaps (strike largo) y k_short (strike corto)."

### Requirement: Validación de vencimientos
El sistema SHALL rechazar con 400 la operación si el call corto ya venció o si el LEAPS no vence después del call corto.

#### Scenario: Vencimientos invertidos
- **WHEN** `fecha_leaps` es igual o anterior a `fecha_short`
- **THEN** el sistema responde 400 con "La LEAPS debe vencer después de la pata corta."

### Requirement: Orden de los strikes
El sistema SHALL rechazar con 400 la operación si `k_leaps` no es menor que `k_short`.

#### Scenario: Strike del LEAPS mayor al del corto
- **WHEN** el usuario envía `k_leaps` = 300 y `k_short` = 270
- **THEN** el sistema responde 400 con "k_leaps debe ser menor que k_short."

### Requirement: Regla del ancho contra el débito
El sistema SHALL calcular el débito neto como prima del LEAPS menos prima del corto, y SHALL rechazar con 422 la estructura si el ancho entre strikes (`k_short` − `k_leaps`) es menor o igual al débito neto.

#### Scenario: Ancho menor al débito
- **WHEN** el ancho entre strikes es 80 y el débito neto es 84.82
- **THEN** el sistema responde 422 indicando que el ancho debe ser mayor al débito neto

#### Scenario: Estructura válida
- **WHEN** el ancho es 60 y el débito neto es 57.415
- **THEN** el sistema responde 200 con el análisis, las griegas netas y los totales por contrato

### Requirement: Delta mínima del LEAPS
El sistema SHALL rechazar con 422 un PMCC cuyo LEAPS tenga delta menor a 0.80, porque con menos delta deja de sustituir a las acciones.

#### Scenario: LEAPS con delta baja
- **WHEN** el LEAPS calculado tiene delta 0.69
- **THEN** el sistema responde 422 con "El LEAPS debe tener delta de 0.8 o más para sustituir a las acciones (este tiene 0.69). Usa un strike más bajo."

### Requirement: Origen de las primas
El sistema SHALL marcar cada pierna con `prima_origen` = `MERCADO` cuando el usuario envía su prima, o `MODELO` cuando la prima se calcula con Black-Scholes, y SHALL guardar también `prima_modelo` para comparar.

#### Scenario: Sin primas en el body
- **WHEN** el usuario no envía `prima_leaps` ni `prima_short`
- **THEN** las dos piernas quedan con `prima_origen` = `MODELO`

### Requirement: Guardar en borrador
El sistema SHALL guardar el PMCC en la colección `pmccs` de MongoDB con estado `BORRADOR`, aplicando todas las reglas del análisis y generando el símbolo OCC de cada pierna.

#### Scenario: Guardado exitoso
- **WHEN** el usuario envía `POST /estrategias/pmcc` con un PMCC válido
- **THEN** el sistema responde 201 con el documento guardado, su `_id`, estado `BORRADOR` y los símbolos OCC

### Requirement: Ejecución en Alpaca paper
El sistema SHALL ejecutar solo PMCC en estado `BORRADOR` (409 en otro caso) y solo si las dos primas son de `MERCADO` (422 en otro caso). La orden SHALL enviarse a Alpaca como orden multi-pierna (`mleg`) de tipo límite por el débito neto, válida por el día, y el estado SHALL pasar a `ENVIADA`.

#### Scenario: Primas del modelo
- **WHEN** el usuario ejecuta un PMCC guardado sin primas
- **THEN** el sistema responde 422 y no envía ninguna orden a Alpaca

#### Scenario: Ejecución correcta
- **WHEN** el usuario ejecuta un PMCC en `BORRADOR` con primas de mercado
- **THEN** el sistema responde 200 con estado `ENVIADA` y el `orden_id` de Alpaca

### Requirement: Seguimiento de la orden
El sistema SHALL consultar la orden en Alpaca y traducir su estado: `filled` → `ABIERTA`, `partially_filled` → `PARCIAL`, `canceled` → `CANCELADA`, `rejected` → `RECHAZADA`, `expired` → `EXPIRADA`. Una orden cancelada o expirada con cantidad llenada mayor a 0 SHALL quedar `PARCIAL`. En estados terminales el sistema SHALL responder con los datos guardados sin consultar a Alpaca, marcando `_desdeCache: true`.

#### Scenario: Orden cancelada
- **WHEN** la orden se cancela en Alpaca sin haberse llenado y el usuario consulta el seguimiento
- **THEN** el estado del PMCC es `CANCELADA`

#### Scenario: Sin orden enviada
- **WHEN** el usuario consulta el seguimiento de un PMCC en `BORRADOR`
- **THEN** el sistema responde 400 con "No hay orden enviada."

### Requirement: Identificador válido
El sistema SHALL responder 400 si el id no es un ObjectId válido y 404 si el PMCC no existe.

#### Scenario: PMCC inexistente
- **WHEN** el usuario ejecuta un id válido que no existe
- **THEN** el sistema responde 404 con "Posición PMCC no encontrada."

### Requirement: Candidatos del optimizador
El sistema SHALL buscar con la cadena real de Alpaca combinaciones LEAPS + corto donde el LEAPS tenga delta de 0.80 a 0.95 (objetivo 0.80), el corto esté fuera del dinero con delta de 0.15 a 0.40 (objetivo 0.30) y los dos tengan spread bid-ask de 15% o menos. Cada combinación SHALL pasar por las reglas del análisis.

#### Scenario: Combinación que no cumple el ancho
- **WHEN** una combinación tiene un ancho menor al débito
- **THEN** el sistema la deja fuera de los resultados y la reporta en `descartadas` con su motivo

### Requirement: Puntaje del optimizador
El sistema SHALL ordenar las combinaciones válidas por un puntaje de 0 a 100 (35% rendimiento mensual, 25% retorno máximo, 20% colchón, 10% breakeven, 10% liquidez) y SHALL regresar `top` resultados (5 por defecto, máximo 20), cada uno con su `body_para_guardar`.

#### Scenario: Optimizar sin fechas
- **WHEN** el usuario envía solo `{"ticker": "AAPL"}`
- **THEN** el sistema elige el vencimiento corto más cercano a 35 días (ventana de 30 a 45) y el LEAPS más cercano a 365 días (ventana de 365 a 900), y responde con `fechas_automaticas: true`

#### Scenario: Mercado cerrado
- **WHEN** no hay contratos con precio y delta en las ventanas
- **THEN** el sistema responde 422 explicando que no hay candidatos

### Requirement: Recomendaciones de empresas
El sistema SHALL recomendar, sin parámetros, las 5 mejores empresas para PMCC de un universo de hasta 60 empresas del S&P 500, con los pesos 35% combinación del optimizador, 25% historial de 2 años, 15% tendencia, 15% LEAPS barato y 10% liquidez. SHALL descartar las empresas cuyo débito por contrato no cabe en el poder de compra, informando el motivo. El resultado SHALL guardarse en memoria 5 minutos con el mercado abierto y 60 minutos con el mercado cerrado.

#### Scenario: Respuesta desde memoria
- **WHEN** el usuario consulta `GET /recomendaciones` dos veces dentro de la vigencia
- **THEN** la segunda respuesta trae `desde_memoria: true` y no llama a Alpaca

#### Scenario: Forzar cálculo nuevo
- **WHEN** el usuario consulta `GET /recomendaciones?refrescar=true`
- **THEN** el sistema recalcula y responde con `desde_memoria: false`

### Requirement: Viabilidad por historial de 2 años
Antes de correr el optimizador, el sistema SHALL revisar 2 años de precios diarios de las 16 mejores empresas de la etapa técnica (el plazo del LEAPS) y SHALL descartar, informando el motivo, las que no subieron en esos 2 años, las que cayeron más de 50% desde un máximo o las que no tienen 2 años de historial.

#### Scenario: Empresa que bajó en 2 años
- **WHEN** una empresa candidata vale menos hoy que hace 2 años
- **THEN** no entra al ranking y aparece en `descartadas` con el motivo

#### Scenario: Empresa con una caída fuerte
- **WHEN** una empresa candidata cayó más de 50% desde un máximo en los últimos 2 años
- **THEN** no entra al ranking y aparece en `descartadas` con el motivo

#### Scenario: Empresa sin 2 años de historial
- **WHEN** Alpaca regresa menos de 400 días hábiles de precios para una empresa candidata
- **THEN** no entra al ranking y aparece en `descartadas` con el motivo
