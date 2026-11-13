# Tasks

## 1. Envío de órdenes sin duplicar

- [x] 1.1 Crear `services/ordenSegura.service.js` (apartar, liberar, enviarSinDuplicar) y mover ahí la lógica que tenía el Wheel; verificar que las pruebas del Wheel siguen pasando.
- [x] 1.2 Usarlo en `ejecutar` y `rolar` del PMCC y en `ejecutar` del Ratio (campos `client_order_id`, `enviando`, `enviando_desde` en los modelos); verificar con `tests/ordenDoble.unit.test.js` (con el código anterior fallan las 4) y contra MongoDB real: 2 peticiones simultáneas → 1 sigue y la otra 409.

## 2. Coberturas

- [x] 2.1 Modelo `coberturas` y servicio con analizar, crear, listar, obtener, eliminar, ejecutar (límite, acciones en Alpaca, poder de compra) y seguimiento; verificar con `tests/coberturas.unit.test.js`.
- [x] 2.2 Rutas con `@openapi`, `request/coberturas.http` y spec `coberturas`.

## 3. Fase 7

- [x] 3.1 `POST /auth` y `GET /auth/yo` (bcrypt + JWT HS256); protección central en `routes/index.js`; 503 sin `JWT_SECRET`; verificar con `tests/auth.unit.test.js` y `tests/rutas.unit.test.js`.
- [x] 3.2 Middleware de contexto (`x-broker`, `x-mode`, `x-database`) y `getBroker` que lo respeta; adaptador de Webull con la misma interfaz.
- [x] 3.3 `Authorization: Bearer {{token}}` en los `.http` que guardan o mandan órdenes y `request/auth.http`.

## 4. Pruebas y documentación

- [x] 4.1 Integración del Wheel (ciclo completo), Ratio, Gamma, Coberturas y auth; el PMCC manda el token.
- [x] 4.2 Pact: Wheel crear y resumen (con estados), Ratio y Gamma `/analizar`.
- [x] 4.3 Pruebas de los servicios `/quant/valuar` e `/quant/iv`.
- [x] 4.4 CI con MongoDB en réplica, Pact e integración; specs nuevas y tabla del README.
