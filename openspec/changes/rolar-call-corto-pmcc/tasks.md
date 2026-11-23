# Tasks

## 1. Modelo de datos

- [x] 1.1 Agregar el arreglo `rolls` con `fecha`, `corto_anterior`, `corto_nuevo`, `debito_acumulado`, `orden_id` y `estado_orden` en `src/api/v1/models/pmcc.js`; verificar que `npm run dev` arranca sin errores de esquema y que una PMCC existente sigue leyéndose sin `rolls`.

## 2. Servicio de rol

- [x] 2.1 Implementar en `src/api/v1/services/pmcc.service.js` la carga y validación del PMCC para rol (ObjectId, existencia, estado `ABIERTA`, pata corta con OCC y vencimiento futuro) con 400/404/409/422; verificar cada caso con llamadas a `POST /estrategias/pmcc/:id/rolar`.
- [x] 2.2 Implementar la selección del nuevo corto desde `obtenerCadena` (ventana 30-45 días, delta 0.15-0.40 más cercana a 0.30, strike OTM, bid/ask válidos, spread ≤ 15%, vencimiento anterior a la LEAPS) y el 422 cuando no haya candidato; verificar contra la cadena real de AAPL que el strike elegido está fuera del dinero y que el vencimiento cae en la ventana.
- [x] 2.3 Pedir una segunda cadena con `obtenerCadena` filtrada al vencimiento del corto actual (`vencimiento: pata VENTA.fecha_vencimiento`), localizar el snapshot de su `simbolo_occ` y tomar su mid como `costo_recompra`; si el símbolo no aparece, responder 422 sin enviar orden. Verificar que no se reutiliza la cadena de 30-45 días y que el 422 aparece cuando el OCC no está.
- [x] 2.4 Implementar el débito acumulado (`prima_leaps_original − prima_corto_original + costo_recompra − prima_nuevo_corto`) y la validación `k_short_nuevo − k_leaps > débito acumulado` con 422; verificar con el caso válido (ancho 120, débito 94) y el inválido (ancho 90, débito 94) descritos en la spec.
- [x] 2.5 Implementar el envío de la orden `mleg` límite `day` con `buy_to_close` del corto actual y `sell_to_open` del nuevo, `limit_price = mid_corto_actual − mid_nuevo_corto` (positivo débito, negativo crédito) y 502 si Alpaca rechaza; verificar en Alpaca paper que la orden muestra las dos piernas y el signo correcto.
- [x] 2.6 Implementar la actualización de la pata `VENTA` (strike, vencimiento, T, prima de mercado, prima de modelo, OCC, griegas), el recálculo de `doc.analisis` con el débito acumulado y el alta de la entrada en `rolls`, conservando `ABIERTA`; verificar que la respuesta trae la PMCC actualizada y que un segundo rol conserva la entrada anterior.
- [x] 2.7 Revisar que ningún error deje el documento modificado cuando Alpaca rechaza, y que los mensajes de boom usen el código correcto (400, 404, 409, 422, 502); verificar con los casos de error de `request/pmcc.http`.

## 3. Controlador y ruta

- [x] 3.1 Agregar `rolar` en `src/api/v1/controllers/pmcc.controller.js` invocando al servicio y respondiendo con `OK('PMCC rolada', ...)`; verificar que la ruta responde y no cae en `/:id` de otra estrategia.
- [x] 3.2 Registrar `router.post('/:id/rolar', PMCCController.rolar)` en `src/api/v1/routes/pmcc.routes.js` y documentarlo con `@openapi` (parámetro `id`, respuestas 200/400/404/409/422/502); verificar que aparece en Swagger y que el endpoint responde 200/409 según el estado.

## 4. Pruebas manuales y documentación

- [x] 4.1 Ampliar `request/pmcc.http` con el flujo de rol: guardar, ejecutar, esperar `ABIERTA` con seguimiento y llamar `POST /estrategias/pmcc/{{guardar...}}/rolar`; verificar que la respuesta trae `orden_id`, `corto_anterior`, `corto_nuevo`, `debito_acumulado` y la entrada en `rolls`.
- [x] 4.2 Agregar a `request/pmcc.http` los casos de error: id inválido (400), id inexistente (404), PMCC en `BORRADOR` (409) y mercado cerrado/sin candidatos (422); verificar que ninguno envía orden a Alpaca.
- [x] 4.3 Ejecutar `npm run test:motor`, `npm run test:unit` y `npm run test:integracion`; verificar que quedan en verde (si alguna suite ya fallaba antes del cambio, anotar la falla y no atribuirla al rol).
- [x] 4.4 Correr `npm run dev` y revisar en consola que la ruta nueva está montada y que el arranque no muestra errores; verificar con una llamada real al endpoint.

## 4b. Corrección del rol (2026-11-20)

- [x] 4b.1 La corta nueva vence DESPUÉS de la actual (ventana: lo más tarde entre hoy+30 / vencimiento actual+1 día, hasta lo más tarde entre hoy+45 / vencimiento actual+45 días) y de los candidatos se toma el primero que cumpla ancho > débito acumulado; si ninguno cumple, 422 con el strike mínimo necesario. Pruebas en `tests/pmccRol.unit.test.js` (3 casos nuevos).
- [x] 4b.2 Precio límite del rol a la mitad entre el precio medio y el natural (`precioLimiteRol`, `FRACCION_ROL = 0.5`) y `precio_limite` opcional en el body; el débito acumulado y la regla usan ese precio. Motivo: el 2026-11-20 el rol de AAPL (380 dic-24 → 380 ene-15) pedía el precio medio y venció sin llenarse. Pruebas: 3 casos nuevos en `tests/pmccRol.unit.test.js` (13 en total).
- [x] 4b.3 Con el mercado cerrado, `rolar` responde 409 "El mercado está cerrado: <motivo>" ANTES de pedir cadenas o mandar orden (`src/api/v2/utils/mercado.js`: lunes a viernes 9:30-16:00 de Nueva York, festivos NYSE 2026-2027 y cierres a las 13:00). Motivo: el 2026-11-20 a las 14:18 (Mazatlán) el rol de AAPL dio un error de estructura confuso porque sin cotizaciones solo quedaba un candidato. Pruebas: 2 casos nuevos en `tests/pmccRol.unit.test.js` (15 en total).

## 5. Integración final

- [x] 5.1 Probar el ciclo completo en Alpaca paper con una PMCC `ABIERTA`: rolar y confirmar en el panel de Alpaca que el corto viejo quedó cerrado y el nuevo abierto, y que el documento conserva la LEAPS y el estado `ABIERTA`. Hecho el 2026-11-23: PMCC AAPL (LEAPS 290 dic-2027) rolada de la 380 del 24-dic-2026 a la 380 del 15-ene-2027; el rol quedó APLICADO y la PMCC sigue ABIERTA.
- [x] 5.2 Revisar `git status --short` y confirmar que solo cambiaron `pmcc.routes.js`, `pmcc.controller.js`, `pmcc.service.js`, `models/pmcc.js` y `request/pmcc.http` (más los artefactos de OpenSpec).

## Workflow follow-up

- Archivar el cambio cuando la revisión del proyecto esté aprobada.
- Registrar el avance en `docs/reportes/sesion-AAAA-MM-DD.md` según el flujo de agentes de CLAUDE.md.
