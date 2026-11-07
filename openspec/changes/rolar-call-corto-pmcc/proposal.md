# Proposal

## Why

Hoy un PMCC en estado `ABIERTA` no se puede mantener: cuando la call corta está por vencer, el usuario tiene que cerrarla y vender otra a mano desde el panel de Alpaca, sin validar la regla del ancho contra el débito ni dejar registro del ciclo. Esto rompe la operación mensual de la estrategia y deja el PMCC sin una ruta que respete sus propias reglas de riesgo.

## What Changes

- Nuevo endpoint `POST /api/v1/estrategias/pmcc/:id/rolar` que solo opera sobre PMCC en estado `ABIERTA`.
- El endpoint elige un nuevo call corto desde la cadena real de Alpaca: delta cercana a 0.30, vencimiento entre 30 y 45 días (objetivo 35), fuera del dinero, con precio y spread aceptables.
- Valida que la estructura siga cumpliendo la regla del PMCC: `k_short_nuevo − k_leaps > débito acumulado`.
- Calcula el débito acumulado con la base de costo real: `prima_leaps_original − prima_corto_original + costo_recompra_corto_actual − prima_nuevo_corto`.
- Envía una sola orden `mleg` de Alpaca paper con dos piernas: `buy_to_close` del corto actual y `sell_to_open` del nuevo corto, tipo `limit`, `time_in_force: day`, con `limit_price` igual al neto del roll a precios medios y la convención de signo de Alpaca (negativo = crédito, positivo = débito).
- Actualiza la pierna `VENTA` del mismo documento PMCC con el nuevo strike, vencimiento, prima, símbolo OCC y griegas; conserva el estado `ABIERTA`.
- Guarda un arreglo `rolls` en el documento con fecha, strike y vencimiento del corto viejo y del nuevo, costo de recompra, prima nueva, débito acumulado y `orden_id` de Alpaca.
- Amplía `request/pmcc.http` con el flujo de rol y sus casos de error.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `pmcc`: se agrega el requisito de rol del call corto (endpoint, selección del nuevo corto, regla del débito acumulado, orden mleg, persistencia del historial y errores de estado/mercado).

## Impact

- Código: `src/api/v1/routes/pmcc.routes.js`, `src/api/v1/controllers/pmcc.controller.js`, `src/api/v1/services/pmcc.service.js` y `src/api/v1/models/pmcc.js`.
- Pruebas manuales: `request/pmcc.http`.
- Broker: Alpaca paper (Trading API) mediante `getBroker('alpaca')`; sin cambios en el adaptador ni en `services/brokers/index.js`.
- Datos: nueva rama `rolls` en la colección `pmccs` de MongoDB; se reemplaza la pata corta existente.
- Fuera de alcance: autenticación (el proyecto aún no la implementa), Webull, ejecución del cierre total del PMCC y rebalanceos automáticos por fecha.
