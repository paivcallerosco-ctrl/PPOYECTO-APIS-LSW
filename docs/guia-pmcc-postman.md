# Guía PMCC paso a paso (Alpaca paper, Webull y Postman)

Equipo 2 "Balines". Esta guía explica la estrategia PMCC con palabras sencillas, cómo entrar a Alpaca y
Webull en modo de práctica, y cómo probar nuestra API en Postman. Todo es con dinero **de práctica**
(paper trading); nunca uses una cuenta real.

---

## 1. ¿Qué es el PMCC? (en palabras sencillas)

**PMCC = Poor Man's Covered Call**, "la call cubierta del pobre".

La idea original (call cubierta) es: compras 100 acciones de Apple y vendes a alguien el derecho de
comprártelas a un precio más alto. Te pagan por ese derecho, y ese pago es tu ganancia mes con mes.
El problema es que 100 acciones de Apple cuestan unos 34,000 dólares.

El PMCC hace lo mismo **más barato**: en lugar de comprar las 100 acciones, compras un contrato de
opción de largo plazo (LEAPS) que se mueve casi igual que las acciones pero cuesta mucho menos. Encima,
cada mes vendes una opción de corto plazo y cobras su precio.

Son **dos patas** (dos operaciones que van juntas):

| Pata | Qué haces | Para qué |
|---|---|---|
| Larga (LEAPS) | **COMPRAS** una call que vence en más de un año, con strike por debajo del precio actual | Sustituye a las 100 acciones |
| Corta | **VENDES** una call que vence en unas semanas, con strike por encima del precio actual | Cobras un pago (prima) cada mes |

### Glosario mínimo

| Palabra | Qué significa |
|---|---|
| **Opción** | Un contrato que da un derecho sobre 100 acciones. |
| **Call** | Derecho a **comprar** 100 acciones a un precio fijo antes de cierta fecha. |
| **Strike (K)** | Ese precio fijo del contrato. |
| **Vencimiento** | Fecha en que el contrato deja de existir. |
| **Prima** | Lo que cuesta el contrato. Se da por acción: prima 5.02 = 502 dólares por contrato (×100). |
| **LEAPS** | Opción que vence en más de un año. |
| **Débito neto** | Lo que pagas al abrir: prima de la LEAPS − prima de la corta. Es lo máximo que puedes perder. |
| **Breakeven** | Precio de la acción en el que ni ganas ni pierdes. |
| **Delta (Δ)** | Cuánto se mueve la opción si la acción sube 1 dólar. Δ 0.85 = se mueve 85 centavos. La LEAPS debe tener Δ ≥ 0.80 para parecerse a las acciones. |
| **Theta (Θ)** | Cuánto valor pierde la opción cada día por el paso del tiempo. En el PMCC te conviene que la theta neta sea positiva. |
| **Gamma, Vega, Rho** | Sensibilidad a: cambios de delta, de volatilidad y de tasa de interés. |
| **Volatilidad** | Qué tanto se mueve el precio. 0.27 = 27% al año. |
| **Asignación** | Cuando la persona a la que le vendiste la call ejerce su derecho. |
| **Símbolo OCC** | Nombre estándar de una opción. `AAPL271217C00260000` = AAPL, vence 2027‑12‑17, Call, strike 260.00. |
| **Paper trading** | Operar con dinero de mentira para practicar. |
| **Orden multi-pata (mleg)** | Una sola orden que abre las dos patas al mismo tiempo. |
| **Market / Limit** | Market: compra al precio que haya. Limit: solo al precio que tú pongas o mejor. |

### La regla de seguridad del PMCC

**Strike de la corta − strike de la LEAPS > débito neto.**

Si no se cumple y te asignan la corta antes de tiempo, podrías perder dinero aunque la acción haya
subido. Nuestra API ahora te avisa en `avisos` y con `analisis.regla_ancho_vs_debito` (true/false).

Ejemplo que **sí** cumple (el de la colección de Postman): LEAPS 260, corta 370 → ancho 110, débito ≈ 100.31.
Ejemplo que **no** cumple (el que estaba antes en `pmcc.http`): LEAPS 280, corta 360 con primas reales →
ancho 80, débito 84.82.

---

## 2. Qué revisé y qué cambié en el código

- **Las rutas de PMCC se habían borrado** al juntar la rama de The Wheel (`routes/index.js`). La API
  respondía 404 en `/estrategias/pmcc`. Las regresé (antes de `/estrategias`, como pide la convención).
- **Avisos de seguridad** en `services/pmcc.service.js`: regla del ancho contra el débito, delta de la
  LEAPS ≥ 0.80 y LEAPS de más de un año. Solo avisan, no bloquean.
- `request/pmcc.http` usa ahora el ejemplo que cumple la regla, y agregué
  `request/pmcc.postman_collection.json` para importar en Postman.
- Probado: analizar ✔, guardar en Mongo ✔ (genera los símbolos OCC), `npm run test:motor` 22/22 ✔.
  Ejecutar y seguimiento llegan hasta Alpaca, pero necesitan las llaves en tu `.env` para completarse.
- **Webull no está conectado a la API todavía** (no hay adaptador). Ver la sección 6.

---

## 3. Entrar a Alpaca (paper) y sacar las llaves

1. Entra a <https://alpaca.markets> y crea tu cuenta (o inicia sesión) en <https://app.alpaca.markets>.
2. Arriba a la izquierda, elige la cuenta **Paper Trading** (no "Live").
3. En **Home**, busca **API Keys** y pulsa **Generate New Keys**.
4. Copia el **Key ID** (empieza con `PK`) y el **Secret**. El Secret solo se ve una vez.
5. En la carpeta del proyecto, copia `.env.example` como `.env` y llena **tú** estas líneas
   (no las pegues en el chat ni las subas a Git; `.env` ya está en `.gitignore`):

   ```
   ALPACA_KEY_ID=
   ALPACA_SECRET_KEY=
   ALPACA_TRADING_URL=https://paper-api.alpaca.markets
   ALPACA_DATA_URL=https://data.alpaca.markets
   ```

   Llena también `CONNECTION_STRING` y `DATABASE` con los datos de Mongo Atlas del equipo
   (sin ellas usa un Mongo local, si tienes uno).
6. En la terminal, dentro del proyecto:

   ```
   npm install
   npm run dev
   ```

   Debe decir `Server is running on: http://localhost:3020/api/v1`.

> En paper las opciones ya vienen habilitadas, no hay que pedir permiso.

---

## 4. Postman paso a paso

### Importar

1. Abre Postman → **Import** → elige `request/pmcc.postman_collection.json`.
2. Abre la colección **PMCC - Equipo 2 Balines** → pestaña **Variables**.
   - `api` ya dice `http://localhost:3020/api/v1`.
   - Solo si quieres usar las peticiones "Extra" (directo a Alpaca): pon tus llaves en la columna
     **Current value** de `alpaca_key_id` y `alpaca_secret_key` (esa columna no se comparte). Guarda.

### Orden de las peticiones

| # | Petición | Qué hace | Qué debes ver |
|---|---|---|---|
| 0 | `GET /health` | Revisa que la API esté viva | `"status": "ok"`, `mongodb: "conectado"` |
| 1 | `GET /account` | Lee tu cuenta paper de Alpaca | `status: "ACTIVE"`, `buying_power` y `options_trading_level` |
| 2 | `GET /estrategias/ratio-spread/cadena/AAPL?...` | Lista las calls que existen en esa fecha | Strikes y precios reales; úsalos para elegir `k_short` (y cambia la fecha para la LEAPS) |
| 3 | `POST /estrategias/pmcc/analizar` | Calcula la estrategia **sin guardar** | `analisis` con débito, breakeven, ganancias, griegas y `avisos` |
| 4 | `POST /estrategias/pmcc` | Guarda la PMCC en estado `BORRADOR` | `data._id` y los dos `simbolo_occ`. Postman guarda el id solo en `pmcc_id` |
| 5 | `POST /estrategias/pmcc/{{pmcc_id}}/ejecutar` | Manda la orden de dos patas a Alpaca **paper** | `estado: "ENVIADA"` y un `orden_id` |
| 6 | `GET /estrategias/pmcc/{{pmcc_id}}/seguimiento` | Pregunta a Alpaca cómo va la orden | `orden_alpaca.status`: `accepted`/`new` → `filled`. Cuando es `filled`, el estado pasa a `ABIERTA` |
| 7 | `GET /orders?status=all&limit=10` | Lista tus órdenes recientes | Debe aparecer la orden del paso 5 |

### Qué poner en el cuerpo (body)

```json
{
  "ticker": "AAPL",
  "precio_subyacente": 343.39,
  "k_leaps": 260,
  "k_short": 370,
  "fecha_leaps": "2027-12-17",
  "fecha_short": "2026-11-20",
  "volatilidad": 0.27
}
```

- `precio_subyacente`: precio actual de la acción (actualízalo el día que pruebes).
- `k_leaps` / `fecha_leaps`: strike y vencimiento de la call que **compras** (largo plazo).
- `k_short` / `fecha_short`: strike y vencimiento de la call que **vendes** (corto plazo).
- `prima_leaps` y `prima_short` son opcionales: si los mandas, se usan precios reales; si no, se calculan
  con Black-Scholes. `tasa_libre_riesgo` es opcional (0.05 por defecto).

### Cómo leer la respuesta de "analizar" (ejemplo 260/370)

- `debito_neto: 100.31` → pagas 100.31 por acción = **10,031 dólares** por contrato. Es la pérdida máxima.
- `breakevens: 341.91` → si el 20 de noviembre AAPL está arriba de 341.91, ganas.
- `max_ganancia: 26.01` en `precio_max_ganancia: 370.19` → lo mejor es que AAPL termine cerca de 370
  (2,601 dólares por contrato).
- `griegas_netas.delta: 0.71` → la posición se mueve como unas 71 acciones.
- `griegas_netas.theta: +0.08` → el paso del tiempo te **paga** unos 8 dólares diarios por contrato.

### Horario y errores comunes

- Alpaca solo llena órdenes de opciones con el **mercado abierto: 9:30 a 16:00 de Nueva York**, que en
  Tepic es **6:30 a 13:00** (desde el 1 de noviembre, 7:30 a 14:00). Fuera de ese horario la orden queda
  `accepted` y se llena al abrir, o se cancela al final del día (`time_in_force: day`).
- `503 Alpaca no está configurado` → faltan las llaves en `.env`; reinicia `npm run dev` después de llenarlas.
- `502 Alpaca: ... not found` o símbolo inválido → ese strike o fecha no existe; revisa la cadena (paso 2).
- `502 ... insufficient buying power` → la cuenta paper no alcanza; usa strikes más baratos o reinicia el
  saldo paper en el panel de Alpaca.
- `409 Solo se puede ejecutar en BORRADOR` → esa PMCC ya se envió; crea otra con el paso 4.

### Para ver la operación en Alpaca (capturas para el profe)

En <https://app.alpaca.markets> (cuenta Paper): **Orders** muestra la orden de dos patas y
**Positions** muestra la LEAPS en positivo y la call corta en negativo cuando ya se llenó.

**Capturas sugeridas:** respuesta de `analizar`, respuesta de `crear` con los símbolos OCC, respuesta de
`ejecutar`, la orden en el panel de Alpaca, y `seguimiento` con `filled`.

---

## 5. ¿Y para "rodar" la corta cada mes?

Cuando la call corta está por vencer, se cierra (`buy_to_close`) y se vende otra nueva más adelante
(`sell_to_open`). Nuestra API **todavía no tiene ese endpoint**; por ahora se hace desde el panel de
Alpaca. Es buen punto de "siguiente avance" para la presentación.

---

## 6. Webull

Nuestra API **no está conectada a Webull**. Su API (OpenAPI) pide solicitar acceso y esperar 1 a 2
días hábiles, y cada petición debe ir firmada con App Key y App Secret, así que **no se puede probar
directo en Postman** sin un servicio intermedio.

Para el avance, hazlo a mano en el **paper trading de la app o del sitio de Webull** y toma capturas:

1. Inicia sesión en Webull (app o escritorio) y entra a **Paper Trading**.
2. Busca AAPL → **Options** → elige el vencimiento largo (diciembre 2027) → **compra** la call de
   strike 260 (orden Limit). Espera a que se llene.
3. Ya llena, elige el vencimiento corto (noviembre 2026) → **vende** la call de strike 370 (Limit).
4. Toma captura de las dos órdenes y de la posición.

Se hacen en dos órdenes separadas (primero la compra) para que nunca quede una call vendida sin
cobertura. Si más adelante les aprueban la OpenAPI, se puede agregar un adaptador en
`services/brokers/` igual que el de Alpaca.
