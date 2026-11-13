# Spec: Autenticación y contexto de la petición (Fase 7)

## Purpose
Que solo un usuario registrado pueda mandar órdenes o cambiar datos, y que cada petición pueda elegir broker, modo y base de datos con
cabeceras. Código: `services/auth.service.js`, `middlewares/auth.middleware.js`, `middlewares/contexto.middleware.js`,
`services/brokers/index.js` y `services/brokers/webull.adapter.js`.

## Requirements

### Requirement: Inicio de sesión
`POST /auth` SHALL comparar email y password (bcrypt) contra los usuarios de Supabase, o de MongoDB con `x-database: mongo`, y regresar un
token JWT (HS256) que vence en `JWT_EXPIRA` (8 h por defecto) con el id, email y nombre del usuario. Email inexistente y password
incorrecto SHALL dar el mismo 401 ("Email o password incorrectos."); faltan datos → 400. Nunca SHALL regresar el hash.

### Requirement: Rutas protegidas
Las peticiones POST, PUT, PATCH y DELETE SHALL pedir `Authorization: Bearer <token>`, salvo las de cálculo que no guardan posiciones
(`*/analizar`, `/estrategias/pmcc/optimizar`, `/estrategias/ratio-spread/sugerir`, `/quant/valuar`, `/quant/iv`, `/metrics`,
`/payoff-matrix`, `/recommend-option-symbol`) y `POST /auth`. Las GET SHALL ser libres. Sin token, con token inválido, con otro
secreto, con algoritmo `none` o vencido SHALL responder 401 con `WWW-Authenticate: Bearer`.

#### Scenario: Mandar una orden sin sesión
- **WHEN** alguien llama `POST /estrategias/wheel/{id}/ejecutar` sin token
- **THEN** el sistema responde 401 y no consulta la base ni Alpaca.

#### Scenario: Servidor sin secreto
- **WHEN** el `.env` no tiene `JWT_SECRET`
- **THEN** las rutas protegidas responden 503: nunca quedan abiertas por un olvido.

### Requirement: Cabeceras de contexto
El sistema SHALL aceptar `x-broker` (`alpaca` por defecto, `webull`), `x-mode` (`online` por defecto, `offline`) y `x-database`
(`supabase` por defecto, `mongo`, para `/usuarios` y `/auth`); un valor distinto SHALL dar 400. `x-broker` y `x-mode` SHALL regresarse en la
respuesta. Con `x-mode: offline` toda llamada al broker SHALL responder 409 y las rutas que solo leen la base SHALL funcionar
(`/underlyings?spot=true` regresa `spot: null`).

### Requirement: Adaptador de Webull
`webull.adapter.js` SHALL tener las mismas funciones que el de Alpaca. Sin `WEBULL_APP_KEY`/`WEBULL_APP_SECRET` SHALL responder 503 ("Webull
no está configurado"); con llaves, 501 hasta que haya sandbox para implementar y probar cada función.
