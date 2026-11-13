# Qué debe llevar la interfaz del screener, y qué ya tiene el backend

Revisión de `PPOYECTO-APIS-LSW` (solo lectura, 12 nov 2026) contra lo que pidió el profe.
Leyenda: ✅ ya existe en el backend · 🟡 existe a medias · ❌ falta crear el endpoint.

## 1. Panel de 12 cores y métricas explícitas

| # | Core | En la pantalla | De dónde sale el dato | Estado |
|---|---|---|---|---|
| 1 | Soportes y resistencias | Líneas S/R en la gráfica, con número de toques | La PWA los calcula con las velas reales de `/mercado/barras` | ✅ |
| 2 | Tendencia y cruces | SMA20/SMA50 y marcas de COMPRA/VENTA en los cruces | La PWA calcula SMA20/50 y cruces con las velas reales de `/mercado/barras` | ✅ |
| 3 | Indicadores (RSI, MACD, ADX, Bollinger) | Lectura en el panel y en el desglose | `GET /indicadores?ticker=` | ✅ |
| 4 | Institucional | Etiquetas en la gráfica: ▲/▼ monto en M USD y fecha | Falta `GET /institucional?ticker=` (13F + sweeps) | ❌ |
| 5 | Noticias | Marcas en la fecha exacta + tabla | `GET /noticias?ticker=` (ya conectado a la gráfica, últimos 7 días) | ✅ |
| 6 | Calendario de eventos | Resultados, FOMC, OpEx y ex-dividendo en la zona futura | Falta `GET /calendario?ticker=` | ❌ |
| 7 | Volatilidad (IV, HV, IV Rank) | Panel y desglose | `POST /quant/iv` + `quant/volatilidad.js` | ✅ |
| 8 | Financiero (Altman Z, Piotroski, P/E, deuda) | Panel, cabecera y regla de veto | Falta `GET /financiero?ticker=` | ❌ |
| 9 | Liquidez | Panel y desglose | Dentro de los recomendadores | 🟡 |
| 10 | Black-Scholes + griegas | Panel operativo (primas, Δ, Γ, Θ, Vega) | `POST /quant/valuar` | ✅ |
| 11 | Monte Carlo | La **probabilidad** que se muestra (ganadoras / trayectorias) | Solo en gamma-scalping; falta en PMCC, Wheel y Ratio | 🟡 |
| 12 | Backtesting | % de acierto histórico | Solo en gamma-scalping | 🟡 |

**Cómo se explica el puntaje (lo que pidió el profe del 68.6 y el 42%):**
- **Compatibilidad** = Σ(sub-puntaje × peso) / Σ pesos de los cores activos. Se ve en la tabla "Desglose",
  core por core, con su razón y su fórmula, y abajo la suma con los números reales (ej. `7,030 / 100 = 70.3`).
- **Probabilidad** = Monte Carlo: `S_T = S·e^((r−σ²/2)T + σ√T·Z)` con σ = IV, r = 5 %, T = DTE/365.
  Se muestra, por ejemplo: "2,828 de 4,000 trayectorias terminan con ganancia = 70.7 %".
- Si se apaga un core, deja de sumar y su capa desaparece de la gráfica. Con menos de 6 cores activos no hay quórum (HOLD).

## 2. Capas en la gráfica de velas (arriba de todo)

- Soportes y resistencias activables (core 1).
- Institucionales: etiqueta con fecha y monto en millones, línea punteada hasta la vela (core 4).
- Noticias: cuadrito con la letra del tipo (R, C, L, P, D, F, M) en la fecha exacta; el color indica el tono (core 5).
- Señales: triángulo ▲ COMPRA / ▼ VENTA y un círculo en el cruce de las medias (core 2).

## 3. Automatización y señales

- Al hacer clic en una recomendación se **precargan** delta, strike(s), fecha de inicio, fecha de fin (vencimiento) y contratos.
- En la gráfica se dibujan la **ENTRADA** (fecha + strike + Δ), la **SALIDA** (vencimiento + strike), la zona de ganancia y los breakevens.
- El usuario revisa, marca "Revisé strike, delta y fechas" y presiona **Iniciar operación**.
  Con backend: `POST /estrategias/<e>` (con `body_para_guardar` de `/recomendaciones`) y después `POST /estrategias/<e>/:id/ejecutar`.
  ⚠️ Gamma Scalping no tiene `/:id/ejecutar` (tiene `POST /` y `/:id/ajustar`), así que hay que confirmar con su responsable cómo se ejecuta.

## 4. Los 3 modos (lo que el profe dijo que faltaba)

Ya existen en `GET /recomendaciones`:
- Libre: sin parámetros.
- Por estrategia: `?estrategia=`.
- Por empresa: `?ticker=`.

La pantalla tiene un selector con los tres modos. El profe solo vio "por empresa", y "por estrategia" es el caso contrario, el que pidió.

## Velas: ya hechas ✅

`GET /mercado/barras?ticker=TSLA&dias=200` responde `{ barras: [{ t, o, h, l, c, v }] }` y la gráfica ya lo usa (etiqueta
"Velas reales"). Con eso, precio, volumen, medias, cruces, soportes/resistencias, RSI, ATR y HV son reales. Siguen pendientes
institucional (core 4), calendario (core 6) y financiero (core 8).
