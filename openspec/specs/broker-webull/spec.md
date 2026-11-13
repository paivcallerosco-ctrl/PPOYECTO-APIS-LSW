# Spec: Broker Webull (x-broker: webull)

## Purpose
Tener Webull listo con la misma interfaz que Alpaca para cuando el equipo consiga acceso a su OpenAPI. Hoy no se puede probar contra
Webull real: la OpenAPI pide una cuenta de EE. UU. (teléfono de EE. UU.). Código: `services/brokers/webull.adapter.js`, construido con el
SDK oficial `webull-openapi-python-sdk` 3.0.4 como referencia.

## Requirements

### Requirement: Configuración
Sin `WEBULL_APP_KEY` o `WEBULL_APP_SECRET` las 12 funciones SHALL responder 503 "Webull no está configurado" sin llamar a Webull. La cuenta
SHALL tomarse de `WEBULL_ACCOUNT_ID` o, si falta, de la primera de `GET /trading/accounts/list`.

### Requirement: Firma
Cada petición SHALL llevar `x-app-key`, `x-timestamp` (UTC, segundos), `x-signature-version: 1.0`, `x-signature-algorithm: HMAC-SHA256`,
`x-signature-nonce` y `x-signature` = Base64(HMAC-SHA256(secret + "&", quote(ruta & params ordenados [& SHA256(cuerpo) en mayúsculas]))),
donde los params son esos headers, `host` y la query.

#### Scenario: Firma igual a la del SDK oficial
- **WHEN** se firma con hora y nonce fijos las mismas peticiones que el SDK oficial (GET con query, POST con cuerpo, query con comas)
- **THEN** la firma es idéntica a la del SDK.

### Requirement: Token 2FA
Si `GET /openapi/config` dice `token_check_enabled`, el adaptador SHALL crear el token (`/auth/tokens/create`), responder 503 hasta que el
usuario lo apruebe en la app de Webull (`/auth/tokens/check` = NORMAL) y después mandar `x-access-token`.

### Requirement: Órdenes
Las órdenes SHALL mandarse a `POST /trading/orders/place` con `new_orders` en el formato del SDK (opción de una pata: `option_strategy:
SINGLE` y una pata con symbol, strike_price, option_expire_date, option_type; mleg: VERTICAL, CALENDAR, DIAGONAL o CUSTOM con precio
positivo y side BUY = débito / SELL = crédito). El id de la orden SHALL ser el `client_order_id`. Con un host que no sea sandbox,
`enviarOrden` SHALL responder 403 salvo `WEBULL_PERMITIR_REAL=true`.

### Requirement: Datos
La cadena SHALL salir de `/trading/instruments/options/contracts/list` + `/market-data/options/snapshots/list` (20 símbolos OCC por
petición) con la forma de Alpaca. Spot, barras diarias y noticias SHALL salir de los endpoints `/market-data/stocks/*` y
`/market-data/news/stock-news/list`. Asignaciones/expiraciones SHALL responder 501.

## Sin verificar contra Webull real
Nombres de los campos de todas las respuestas (saldo, posiciones, órdenes, snapshots, barras, noticias), lista de status, el nombre de
estrategia que Webull acepta en cada combo y el host de datos del sandbox.
