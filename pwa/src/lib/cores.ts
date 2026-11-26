// =====================================================================================================
// ARCHIVO: pwa/src/lib/cores.ts  →  LOS 13 CORES: CALIFICACIÓN, VETOS Y COMPATIBILIDAD
// -----------------------------------------------------------------------------------------------------
// QUÉ HACE, en orden:
//   1. CORES        → la lista de los 13 cores con su importancia (pesoBase).
//   2. lecturas     → el texto corto que sale debajo de cada core en el panel.
//   3. puntajes     → la CALIFICACIÓN 0–100 de cada core para cada estrategia (la columna "Calificación").
//   4. vetos        → reglas que BLOQUEAN una estrategia aunque su calificación sea alta.
//   5. evaluar      → compatibilidad = Σ(calificación × importancia) / Σ importancias de los cores activos con datos.
// CÓMO LEER LOS NÚMEROS:
//   [Estándar] = umbral o fórmula conocida en finanzas.
//   [Equipo]   = regla que eligió el equipo; casi todas siguen la forma "50 + algo × señal": 50 es neutro y la
//                señal (de −1 a +1) sube o baja la nota. limitar() recorta siempre a 0–100.
// =====================================================================================================
// =====================================================================================================
// ÍNDICE: QUIÉN EXPONE CADA CORE Y DÓNDE ESTÁ (busca el nombre del core con Ctrl+F en este archivo)
// -----------------------------------------------------------------------------------------------------
//  1. ZAID   · Soportes y resistencias (6) ... calificación: aquí, "CORE: Soportes y resistencias"
//                                              cálculo: lib/soportes.ts → nivelesSR · lib/analisis.ts → posRango
//            · Tendencia y cruces (8) ........ calificación: aquí, "CORE: Tendencia y cruces"
//                                              cálculo: lib/tendencia.ts → puntajeTendencia, crucesMedias, adx
//                                              backend: src/api/v2/quant/tecnico.js
//  2. CUATE  · Indicadores (6) ............... calificación: aquí, "CORE: Indicadores"
//                                              cálculo: lib/indicadores.ts → rsi, macdHistograma, momentum,
//                                              senalesIndicadores · lib/confluencia.ts · backend: quant/indicadores.js
//            · Actividad de opciones (4) ..... calificación: aquí, "CORE: Actividad de opciones"
//                                              backend: src/api/v2/services/actividadOpciones.service.js
//  3. SILVA  · Noticias (4) .................. calificación: aquí, "CORE: Noticias"
//                                              cálculo: lib/analisis.ts → nivelNoticias, tonoNoticias
//                                              backend: src/api/v2/services/noticias.service.js
//            · Calendario (2) ................ calificación: aquí, "CORE: Calendario"
//                                              cálculo: lib/analisis.ts → eventosCalendario
//                                              backend: src/api/v2/services/calendario.service.js
//            · Financiero (8) ................ calificación: aquí, "CORE: Financiero"
//                                              cálculo: lib/analisis.ts → calidadFinanciera
//                                              backend: src/api/v2/services/financiero.service.js (SEC)
//  4. KEVIN  · Historia 2 años (10) .......... calificación: aquí, "CORE: Historia 2 años"
//                                              cálculo: lib/analisis.ts → historia2a
//            · Liquidez (10) ................. calificación: aquí, "CORE: Liquidez"
//                                              cálculo: lib/analisis.ts → calidadLiquidez, volUsdM
//  5. PABLO  · Volatilidad (12) .............. calificación: aquí, "CORE: Volatilidad"
//                                              cálculo: lib/strategies.ts → nivelVol
//                                              backend: src/api/v2/services/volatilidad.service.js
//            · Precio y griegas (12) ......... calificación: aquí, "CORE: Precio y griegas"
//                                              cálculo: lib/strategies.ts → construirPlan · lib/quant.ts → blackScholes
//  6. (por asignar) · Monte Carlo (12) ....... calificación: aquí, "CORE: Monte Carlo" · cálculo: lib/strategies.ts → monteCarlo
//                   · Backtesting (6) ........ calificación: aquí, "CORE: Backtesting" · cálculo: lib/strategies.ts → backtest
// TODOS: la compatibilidad y el estado están en evaluar(); los vetos en vetos() (al final de este archivo).
// =====================================================================================================
// FIC: Los 13 cores, su lectura por empresa y su sub-puntaje (0–100) por estrategia, todos con datos reales.
// Compatibilidad = Σ(subᵢ × pesoᵢ) / Σ pesos de los cores activos → explicable línea por línea (sin caja negra).
// Si un core no tiene datos (por ejemplo, la SEC no respondió), NO se rellena con un valor: queda "sin datos" y no
// cuenta en la suma.
// FIC: The 12 cores with real data; a core without data is excluded from the weighted mean.
import type { Analisis, CoreConfig, CoreDef, CoreLectura, CorePuntaje, Evaluacion, Plan, ResultadoBacktest, ResultadoMC, StrategyId } from '../types/screener';
import { diasEntre, fechaCorta } from './dates';
import { limitar } from './quant';
import { nombreBroker } from '../broker/broker';
import { TEXTO_PARAMETROS_INDICADORES } from './indicadores';
import { backtest, construirPlan, monteCarlo, nivelVol, varianteRatio } from './strategies';

const BROKER = nombreBroker(); // se lee al cargar: cambiar de broker recarga la página

// CORES: cada uno tiene id, nombre, grupo, descripción, pesoBase (importancia), razón del peso y fuente del dato.
// Importancias [Equipo], suman 100:
//   Gráfica / momento de entrada (30): S/R 6 · Tendencia 8 · Indicadores 6 · Actividad 4 · Noticias 4 · Calendario 2
//   Filtros de la empresa (40):        Historia 10 · Volatilidad 12 · Financiero 8 · Liquidez 10
//   Valuación de la opción (30):       Precio y griegas 12 · Monte Carlo 12 · Backtesting 6
// Volatilidad, Precio y griegas y Monte Carlo pesan más porque son lo que más mueve el resultado de una opción.
export const CORES: CoreDef[] = [
  { id: 'sr', nombre: 'Soportes y resistencias', grupo: 'GRAFICA', descripcion: 'Niveles donde el precio rebotó varias veces (más toques = más fuerte)', pesoBase: 6, razonPeso: 'Marca dónde conviene poner los strikes, pero los niveles se rompen seguido.', fuente: `Precios de ${BROKER}`, color: '#8b95a7' },
  { id: 'tendencia', nombre: 'Tendencia y cruces', grupo: 'GRAFICA', descripcion: 'Media de 20 días contra la de 50, sus cruces y la fuerza de la tendencia (ADX 14)', pesoBase: 8, razonPeso: 'La dirección del precio dice si la estrategia tiene el viento a favor.', fuente: `Precios de ${BROKER}`, color: '#e3a03b' },
  { id: 'indicadores', nombre: 'Indicadores', grupo: 'GRAFICA', descripcion: `${TEXTO_PARAMETROS_INDICADORES} (parámetros fijos)`, pesoBase: 6, razonPeso: 'Confirman el momento de entrada (sobrecompra, impulso y cuánto se mueve la acción al día); son de corto plazo.', fuente: `Precios de ${BROKER}` },
  { id: 'actividad', nombre: 'Actividad de opciones', grupo: 'GRAFICA', descripcion: 'Contratos con volumen mayor a su open interest (dinero nuevo entrando)', pesoBase: 4, razonPeso: 'Muestra dónde entra dinero nuevo en opciones, pero es una señal de un solo día.', fuente: `Opciones de ${BROKER}`, color: '#3fb6c9' },
  { id: 'noticias', nombre: 'Noticias', grupo: 'GRAFICA', descripcion: 'Tipo de evento, tono e impacto', pesoBase: 4, razonPeso: 'Las noticias fuertes mueven el precio, pero su efecto se diluye en pocos días.', fuente: BROKER === 'Alpaca' ? 'Noticias de Alpaca (Benzinga)' : `Noticias de ${BROKER}`, color: '#d9b44a' },
  { id: 'calendario', nombre: 'Calendario de eventos', grupo: 'GRAFICA', descripcion: 'Resultados, FOMC, ex-dividendo y vencimientos antes de que venza la operación', pesoBase: 2, razonPeso: 'Avisa de resultados o juntas de la Fed antes del vencimiento; pocas veces cambia la decisión.', fuente: `${BROKER}, Reserva Federal`, color: '#9aa4b5' },
  { id: 'historia', nombre: 'Historia 2 años', grupo: 'EMPRESA', descripcion: 'Cuánto subió en 2 años, su peor caída y qué tanto estuvo arriba de su promedio de 200 días', pesoBase: 10, razonPeso: 'Dos años de comportamiento real: si sube sin desplomes, quedarse con la acción es menos riesgoso.', fuente: `Precios de ${BROKER} (2 años)` },
  { id: 'volatilidad', nombre: 'Volatilidad', grupo: 'EMPRESA', descripcion: 'IV real contra la volatilidad histórica (IV Rank cuando hay historia)', pesoBase: 12, razonPeso: 'Es lo que más mueve el precio de una opción: decide si conviene comprarla o venderla.', fuente: `Opciones de ${BROKER}` },
  { id: 'financiero', nombre: 'Financiero', grupo: 'EMPRESA', descripcion: 'Altman Z, Piotroski, P/E y deuda/EBITDA', pesoBase: 8, razonPeso: 'Una empresa con malas finanzas puede caer fuerte aunque el contrato se vea bien.', fuente: 'Reportes anuales a la SEC' },
  { id: 'liquidez', nombre: 'Liquidez', grupo: 'EMPRESA', descripcion: 'Volumen en dólares, spread y open interest de las opciones', pesoBase: 10, razonPeso: 'Sin volumen ni spread angosto la orden se llena caro o no se llena.', fuente: BROKER },
  { id: 'bs', nombre: 'Precio y griegas', grupo: 'OPCION', descripcion: 'Qué tan eficiente es la estructura con los precios reales', pesoBase: 12, razonPeso: 'Dice si el contrato conviene con sus precios reales: es el centro de la decisión.', fuente: `Cadena de opciones de ${BROKER}` },
  { id: 'montecarlo', nombre: 'Monte Carlo', grupo: 'OPCION', descripcion: '4,000 caminos del precio con la IV real', pesoBase: 12, razonPeso: 'Es la probabilidad de ganar con la volatilidad real del mercado.', fuente: `Cálculo con datos de ${BROKER}` },
  { id: 'backtest', nombre: 'Backtesting', grupo: 'OPCION', descripcion: 'La misma estructura en los movimientos reales del pasado', pesoBase: 6, razonPeso: 'Prueba la estructura con lo que pasó de verdad, aunque el pasado no se repite igual.', fuente: `Precios de ${BROKER}` },
];

// GRUPOS: los tres títulos con que el panel agrupa los cores.
export const GRUPOS: Record<CoreDef['grupo'], string> = {
  GRAFICA: 'Se dibujan en la gráfica · momento de entrada',
  EMPRESA: 'Filtros de la empresa',
  OPCION: 'Valuación de la opción',
};

// Importancia de cada core (pesoBase): suman 100, así que cada número es el % de la calificación.
// Empresa 40 (volatilidad, liquidez, historia, finanzas) · Valuación de la opción 30 · Gráfica / momento de entrada 30.

// configInicial: al abrir la pantalla todos los cores están activos (checkbox) con su importancia base.
export const configInicial = (): Record<string, CoreConfig> =>
  Object.fromEntries(CORES.map((c) => [c.id, { activo: true, peso: c.pesoBase }]));

// Ayudantes de formato para los textos: f2 = 2 decimales, pct = porcentaje, miles = "12 mil" / "1.5 M",
// usdCorto = "86 mil millones".
const f2 = (x: number) => x.toFixed(2);
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const miles = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)} M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)} mil` : String(Math.round(x)));
const usdCorto = (x: number) => (x >= 1e12 ? `${(x / 1e12).toFixed(2)} billones` : x >= 1e9 ? `${(x / 1e9).toFixed(0)} mil millones` : `${(x / 1e6).toFixed(0)} millones`);

/** Valor corto de cada core para la empresa (lo que se ve en el panel de cores). */
// lecturas: el texto corto de cada core en el panel (ej. "S 299.55 · R 333.25").
// Tendencia: > 0.2 = Alcista, < −0.2 = Bajista, en medio = Lateral [Equipo]. Noticias: tono > 0.2 positivo,
// < −0.2 negativo [Equipo].
export const lecturas = (a: Analisis): CoreLectura[] => {
  const n = a.velas.length;
  const s = a.soportes[0];
  const r = a.resistencias[0];
  const ultCruce = a.cruces[a.cruces.length - 1];
  const prox = a.calendario[0];
  const f = a.financiero;
  return [
    { id: 'sr', lectura: `S ${s ? f2(s.precio) : '—'} · R ${r ? f2(r.precio) : '—'}` },
    { id: 'tendencia', lectura: `${a.tendencia > 0.2 ? 'Alcista' : a.tendencia < -0.2 ? 'Bajista' : 'Lateral'}${ultCruce ? ` · cruce ${ultCruce.tipo === 'COMPRA' ? '↑' : '↓'} ${fechaCorta(a.velas[ultCruce.idx].fecha)}` : ''}` },
    { id: 'indicadores', lectura: `RSI ${a.rsi.toFixed(0)} · ATR ${f2(a.atr)}` },
    { id: 'actividad', lectura: a.actividad ? `${a.actividad.totalInusuales} inusuales · P/C ${a.actividad.putCall != null ? f2(a.actividad.putCall) : '—'}` : 'sin datos' },
    { id: 'noticias', lectura: BROKER !== 'Alpaca' && !a.noticias.length ? `sin datos · ${BROKER}` : `${a.nivelNoticias.replace('_', ' ').toLowerCase()} · ${a.tonoNoticias > 0.2 ? 'positivo' : a.tonoNoticias < -0.2 ? 'negativo' : 'neutro'}` },
    { id: 'calendario', lectura: prox ? `${prox.tipo === 'RESULTADOS' ? 'Resultados' : prox.tipo === 'OPEX' ? 'Vencimiento' : prox.tipo === 'FOMC' ? 'FOMC' : 'Ex-div'} ${fechaCorta(prox.fecha)}` : 'sin datos' },
    { id: 'historia', lectura: a.historia ? `${a.historia.rendimiento >= 0 ? '+' : ''}${pct(a.historia.rendimiento, 0)} · caída ${pct(a.historia.caidaMax, 0)}` : 'menos de 2 años' },
    { id: 'volatilidad', lectura: a.ivFuente === 'ALPACA' ? `IV ${pct(a.iv, 0)} · ${a.ivRank != null ? `Rank ${a.ivRank.toFixed(0)}` : `IV/HV ${f2(a.primaVol)}`}` : `Sin IV · HV20 ${pct(a.hv20, 0)}` },
    { id: 'financiero', lectura: f ? `Z ${f.altmanZ != null ? f.altmanZ.toFixed(1) : '—'} · F ${f.piotroski}/${f.piotroskiEvaluados}` : 'sin datos' },
    { id: 'liquidez', lectura: `$${a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(1)}B` : `${a.volUsdM.toFixed(0)}M`}/día${a.openInterest != null ? ` · OI ${miles(a.openInterest)}` : ''}` },
    { id: 'bs', lectura: 'por estrategia' },
    { id: 'montecarlo', lectura: 'por estrategia' },
    { id: 'backtest', lectura: `${n} días` },
  ];
};

// FIC: Sub-puntaje 0–100 de cada core para cada estrategia, con la razón en texto. Cada fórmula se muestra al usuario.
// FIC: 0–100 sub-score per core and strategy, with a human-readable reason and formula.
// puntajes: CALIFICACIÓN 0–100 de cada core para la estrategia "id". Cada core usa una fórmula distinta según la
// estrategia, porque el mismo dato le conviene a una y a otra no (ej. una tendencia alcista ayuda al PMCC pero
// estorba al Ratio, que quiere un mercado quieto).
/** Variante del Ratio/Backspread del CONTRATO que se califica (la que mandó el recomendador o la que eligió el usuario).
 * Solo si el plan no trae variante se usa la regla de la pantalla (varianteRatio). Así los cores y el veto califican la
 * MISMA operación que se muestra (antes un Ratio 1×2 con pérdida ilimitada podía calificarse como Backspread y salir verde). */
export const varianteDelPlan = (a: Analisis, plan: Plan): 'RATIO' | 'BACKSPREAD' =>
  plan.variante === 'RATIO' || plan.variante === 'BACKSPREAD' ? plan.variante : varianteRatio(a);

const puntajes = (a: Analisis, id: StrategyId, plan: Plan, mc: ResultadoMC, bt: ResultadoBacktest): CorePuntaje[] => {
  const p = a.posRango;
  const t = a.tendencia;
  const m = a.momentum;
  const tono = a.tonoNoticias;
  // ruido de noticias [Equipo]: ALTO = 1, MEDIO = 0.6, BAJO = 0.25, sin noticias = 0.
  // vendeVol: Wheel y la variante Ratio venden volatilidad (les conviene que la acción se quede quieta).
  const ruido = a.nivelNoticias === 'ALTO' ? 1 : a.nivelNoticias === 'MEDIO' ? 0.6 : a.nivelNoticias === 'BAJO' ? 0.25 : 0;
  const ratio = id === 'ratio_backspread' ? varianteDelPlan(a, plan) : '';
  const vendeVol = id === 'wheel' || ratio === 'RATIO';
  const S = a.soportes[0]?.precio;
  const R = a.resistencias[0]?.precio;
  const out: CorePuntaje[] = [];

  // ──────── CORE: Soportes y resistencias · importancia 6 · EXPONE: ZAID ────────
  // Datos: lib/soportes.ts (nivelesSR) y posRango en lib/analisis.ts (analizar).
  // S/R [Equipo]:
  //   PMCC  → espacio hasta la resistencia ÷ 8% × 100. 8% ≈ lo que puede subir una acción en ~30 días sin chocar con
  //           el techo; sin resistencia cercana cuenta como 8% (nota 100).
  //   Wheel → (1 − posRango) × 100: más cerca del soporte = mejor (la put vendida tiene un piso debajo).
  //   Ratio → 100 − |posRango − 0.5| × 200: ideal a la mitad del rango (que no se dispare).
  //   Backspread → posRango × 100: quiere estar cerca de romper la resistencia.
  //   Gamma → 30 + |posRango − 0.5| × 140: cerca de un extremo hay más probabilidad de movimiento.
  // Soportes y resistencias
  const sr = {
    pmcc: { v: limitar(((R ? (R - a.spot) / a.spot : 0.08) / 0.08) * 100), r: R ? `Espacio de ${pct((R - a.spot) / a.spot)} hasta la resistencia ${f2(R)}; la call corta conviene cerca o arriba de ella.` : 'Sin resistencia cercana: espacio libre al alza.' },
    wheel: { v: limitar((1 - p) * 100), r: S ? `Precio al ${pct(p, 0)} del rango; más cerca del soporte ${f2(S)} = put con respaldo.` : 'Sin soporte claro debajo.' },
    ratio_backspread: ratio === 'RATIO'
      ? { v: limitar(100 - Math.abs(p - 0.5) * 200), r: `Ratio necesita que el precio no se dispare: posición en rango ${pct(p, 0)} (ideal 50%).` }
      : { v: limitar(p * 100), r: `Backspread quiere ruptura: precio al ${pct(p, 0)} del camino a la resistencia.` },
    gamma_scalping: { v: limitar(30 + Math.abs(p - 0.5) * 140), r: `Cerca de un extremo del rango (${pct(p, 0)}) hay más probabilidad de ruptura y movimiento.` },
  }[id];
  out.push({ id: 'sr', sub: sr.v, razon: sr.r, formula: 'posición = (precio − S) / (R − S)' });

  // ──────── CORE: Tendencia y cruces · importancia 8 · EXPONE: ZAID ────────
  // Datos: lib/tendencia.ts (puntajeTendencia, crucesMedias, adx).
  // Tendencia (t de −1 a +1) [Equipo]:
  //   PMCC / Backspread → 50 + 50·t (alcista suma, bajista resta).
  //   Wheel  → 65 + 45·t (tolera lateral; solo castiga la bajista).
  //   Ratio  → 100 − 100·|t| (prefiere lateral).
  //   Gamma  → 40 + 60·|t| (no importa la dirección, sí que se mueva).
  //   ADX ≥ 25 = tendencia con fuerza [Estándar, Wilder].
  // Tendencia y cruces
  const ten = {
    pmcc: { v: 50 + 50 * t, r: 'PMCC gana si la acción sube despacio: premia tendencia alcista.' },
    wheel: { v: limitar(65 + 45 * t), r: 'Wheel tolera lateral o alcista; castiga tendencia bajista (asignación con pérdida).' },
    ratio_backspread: ratio === 'RATIO' ? { v: 100 - 100 * Math.abs(t), r: 'Ratio prefiere mercado lateral.' } : { v: 50 + 50 * t, r: 'Backspread de calls necesita impulso al alza.' },
    gamma_scalping: { v: 40 + 60 * Math.abs(t), r: 'Gamma no depende de la dirección, sí de que se mueva.' },
  }[id];
  out.push({ id: 'tendencia', sub: limitar(ten.v), razon: `${ten.r} Tendencia = ${f2(t)} (−1 a +1). ADX ${a.adx.toFixed(1)}: ${a.adx >= 25 ? 'tendencia con fuerza' : 'tendencia débil'}.`, formula: 't = 0.75·tanh(12·(SMA20/SMA50 − 1)) ± 0.25' });

  // ──────── CORE: Indicadores · importancia 6 · EXPONE: CUATE ────────
  // Datos: lib/indicadores.ts (rsi, macdHistograma, momentum, senalesIndicadores) y lib/confluencia.ts.
  // Indicadores (m = momentum de −1 a +1 con RSI 14 y MACD 12/26/9) [Equipo]:
  //   PMCC / Backspread → 50 + 50·m.
  //   Wheel → (100 − RSI) × 0.6 + 40 × (1 − |m|): prefiere RSI bajo (no comprar caro) y poco impulso.
  //   Ratio → 100 − 60·|m|, y −20 si el ATR es más de 3% del precio (se mueve demasiado).
  //   Gamma → 30 + (ATR% ÷ 4%) × 70, máximo 100: un ATR de 4% del precio al día ya es mucho movimiento.
  // Indicadores
  const atrPct = a.atr / a.spot;
  const ind = {
    pmcc: 50 + 50 * m,
    wheel: limitar(100 - a.rsi) * 0.6 + 40 * (1 - Math.abs(m)),
    ratio_backspread: ratio === 'RATIO' ? 100 - 60 * Math.abs(m) - (atrPct > 0.03 ? 20 : 0) : 50 + 50 * m,
    gamma_scalping: 30 + limitar((atrPct / 0.04) * 70, 0, 70),
  }[id];
  out.push({ id: 'indicadores', sub: limitar(ind), razon: `RSI ${a.rsi.toFixed(1)}, histograma MACD ${a.macdHist >= 0 ? 'positivo' : 'negativo'}, ATR ${f2(a.atr)} (${pct(atrPct)} del precio). Momentum = ${f2(m)}.`, formula: 'm = ½·(RSI−50)/25 + ½·tanh(MACD_hist / 0.4% precio) · el ATR mide cuánto se mueve la acción al día' });

  // ──────── CORE: Actividad de opciones · importancia 4 · EXPONE: CUATE ────────
  // Datos: backend src/api/v2/services/actividadOpciones.service.js (calcularActividad).
  // Actividad de opciones [Equipo]:
  //   sesgo = (vol. inusual calls − puts) / total → −1 todo puts … +1 todo calls.
  //   intensidad = inusuales ÷ 10 (10 o más = intensidad completa).
  //   PMCC / Backspread → 50 + 40·sesgo·intensidad.
  //   Wheel → 60 + 30·sesgo·intensidad, y −15·intensidad extra si el dinero va a puts.
  //   Ratio → 70 − 40·intensidad (mucho dinero nuevo = posible movimiento fuerte).
  //   Gamma → 40 + 55·intensidad (le conviene el movimiento).
  //   "Inusual" = volumen ≥ 100 y volumen ≥ open interest (lo define el backend en actividadOpciones.service.js).
  // Actividad de opciones: dinero nuevo en calls (alcista) o en puts (bajista/cobertura)
  if (a.actividad) {
    const ac = a.actividad;
    const volIn = (tipo: 'CALL' | 'PUT') => ac.inusuales.filter((c) => c.tipo === tipo).reduce((s, c) => s + c.volumen, 0);
    const vc = volIn('CALL');
    const vp = volIn('PUT');
    const sesgo = vc + vp > 0 ? (vc - vp) / (vc + vp) : 0; // −1 puts … +1 calls
    const intensidad = Math.min(1, ac.totalInusuales / 10);
    const v = {
      pmcc: 50 + 40 * sesgo * intensidad,
      wheel: 60 + 30 * sesgo * intensidad - 15 * intensidad * (sesgo < 0 ? 1 : 0),
      ratio_backspread: ratio === 'RATIO' ? 70 - 40 * intensidad : 50 + 40 * sesgo * intensidad,
      gamma_scalping: 40 + 55 * intensidad,
    }[id];
    out.push({ id: 'actividad', sub: limitar(v), razon: `${ac.totalInusuales} contratos con volumen mayor a su open interest (${miles(vc)} en calls, ${miles(vp)} en puts). Put/Call del día ${ac.putCall != null ? f2(ac.putCall) : '—'}.`, formula: 'inusual = volumen ≥ 100 y volumen / open interest ≥ 1' });
  } else {
    out.push({ id: 'actividad', sub: 0, razon: 'No llegaron los datos de actividad de opciones: este core no cuenta.', sinDatos: true });
  }

  // ──────── CORE: Noticias · importancia 4 · EXPONE: SILVA ────────
  // Datos: nivelNoticias y tonoNoticias en lib/analisis.ts; backend services/noticias.service.js.
  // Noticias [Equipo]:
  //   Wheel / Ratio (venden volatilidad) → 80 − 55·ruido + 15·tono.
  //   PMCC → 55 + 35·tono − 10·ruido (tono positivo ayuda a la LEAPS).
  //   Backspread / Gamma → 45 + 45·ruido (las noticias traen el movimiento que compran).
  // Noticias
  if (BROKER !== 'Alpaca' && !a.noticias.length) {
    out.push({ id: 'noticias', sub: 0, razon: `Sin datos: ${BROKER} no entrega noticias, este core no cuenta.`, sinDatos: true });
  } else {
  const not = vendeVol ? 80 - 55 * ruido + 15 * tono : id === 'pmcc' ? 55 + 35 * tono - 10 * ruido : 45 + 45 * ruido;
  out.push({ id: 'noticias', sub: limitar(not), razon: `Actividad ${a.nivelNoticias.toLowerCase().replace('_', ' ')}, tono ${f2(tono)}. ${vendeVol ? 'Vender volatilidad con noticias fuertes es riesgoso.' : id === 'pmcc' ? 'Tono positivo ayuda a la LEAPS.' : 'Las noticias traen el movimiento que esta estrategia compra.'}` });
  }

  // ──────── CORE: Calendario · importancia 2 · EXPONE: SILVA ────────
  // Datos: eventosCalendario en lib/analisis.ts; backend services/calendario.service.js.
  // Calendario [Equipo]: choque = resultados 0.6 + FOMC 0.25 + ex-dividendo 0.15 (solo si hay call vendida que
  // puedan ejercer antes del dividendo). Los resultados pesan más porque mueven mucho más el precio.
  //   Wheel / Ratio → 85 − 70·choque · PMCC → 78 − 40·choque · Backspread / Gamma → 45 + 50·choque.
  // Calendario: eventos reales antes del vencimiento de la operación
  if (a.calendario.length) {
    const antes = a.calendario.filter((e) => e.fecha <= plan.fechaFin && e.tipo !== 'OPEX');
    const resultados = antes.some((e) => e.tipo === 'RESULTADOS');
    const exDiv = antes.some((e) => e.tipo === 'EX_DIVIDENDO');
    const fomc = antes.some((e) => e.tipo === 'FOMC');
    const choque = (resultados ? 0.6 : 0) + (fomc ? 0.25 : 0) + (exDiv && (id === 'pmcc' || ratio === 'RATIO') ? 0.15 : 0);
    const v = vendeVol ? 85 - 70 * choque : id === 'pmcc' ? 78 - 40 * choque : 45 + 50 * choque;
    const lista = antes.map((e) => `${e.tipo === 'RESULTADOS' ? 'resultados' : e.tipo === 'FOMC' ? 'FOMC' : 'ex-dividendo'} ${fechaCorta(e.fecha)}`).join(', ');
    const sinRes = a.diasAResultados == null ? ' La fecha de resultados no está disponible.' : '';
    out.push({ id: 'calendario', sub: limitar(v), razon: `${lista ? `Antes del vencimiento (${fechaCorta(plan.fechaFin)}): ${lista}.` : `Sin eventos fuertes antes del vencimiento (${fechaCorta(plan.fechaFin)}).`}${sinRes}`, formula: 'resultados 60% · FOMC 25% · ex-dividendo 15% (solo calls vendidas)' });
  } else {
    out.push({ id: 'calendario', sub: 0, razon: 'No llegó el calendario: este core no cuenta.', sinDatos: true });
  }

  // ──────── CORE: Historia 2 años · importancia 10 · EXPONE: KEVIN ────────
  // Datos: historia2a en lib/analisis.ts.
  // Historia 2 años [Equipo]:
  //   subida     = rendimiento de 2 años ÷ 60% × 100 (subir 60% en 2 años ≈ 26% al año = 100).
  //   aguante    = (1 + peor caída ÷ 50%) × 100 (caer 50% = 0; no caer = 100).
  //   constancia = % de días arriba del promedio de 200 días × 100.
  //   estable    = 100 − (HV 2 años − 15%) ÷ 45% × 100 (volatilidad de 15% = 100, 60% = 0).
  //   movida     = HV 2 años ÷ IV × 60 (para Gamma: se mueve más de lo que cuesta la opción).
  //   PMCC → 40% subida + 30% aguante + 30% constancia; Wheel → 30/40/30; Backspread → 40/20/40.
  // Historia de 2 años: las alcistas (PMCC, Wheel, Backspread) quieren que haya subido sin caídas fuertes; el Ratio
  // (vende volatilidad) quiere estabilidad; Gamma quiere que la acción se mueva más de lo que cuesta la opción.
  const h = a.historia;
  if (h) {
    const subida = limitar((h.rendimiento / 0.6) * 100);
    const aguante = limitar((1 + h.caidaMax / 0.5) * 100);
    const constancia = h.diasSobreSma200 * 100;
    const estable = limitar(100 - ((h.hv2a - 0.15) / 0.45) * 100);
    const movida = limitar((h.hv2a / Math.max(a.iv, 0.01)) * 60);
    const v = {
      pmcc: 0.4 * subida + 0.3 * aguante + 0.3 * constancia,
      wheel: 0.3 * subida + 0.4 * aguante + 0.3 * constancia,
      ratio_backspread: ratio === 'RATIO' ? 0.5 * estable + 0.3 * aguante + 0.2 * (100 - Math.abs(constancia - 50) * 2) : 0.4 * subida + 0.2 * aguante + 0.4 * constancia,
      gamma_scalping: 0.6 * movida + 0.4 * (100 - constancia * 0.5),
    }[id];
    const txt = `En 2 años ${h.rendimiento >= 0 ? 'subió' : 'bajó'} ${pct(Math.abs(h.rendimiento))}, su peor caída fue de ${pct(h.caidaMax)} y estuvo arriba de su promedio de 200 días el ${pct(h.diasSobreSma200, 0)} del tiempo (volatilidad de 2 años ${pct(h.hv2a)}).`;
    const porQue = { pmcc: 'La LEAPS dura más de un año: conviene una acción que suba sin desplomes.', wheel: 'Si asignan, te quedas con la acción: conviene una que se recupere.', ratio_backspread: ratio === 'RATIO' ? 'El ratio vende volatilidad: conviene una acción estable.' : 'El backspread compra subida: conviene una acción con tendencia.', gamma_scalping: 'Gamma gana si la acción se mueve más de lo que cuesta la opción (volatilidad de 2 años contra la IV).' }[id];
    out.push({ id: 'historia', sub: limitar(v), razon: `${porQue} ${txt}`, formula: 'subida = rendimiento 2 años / 60% · aguante = 1 + caída máx / 50% · constancia = días arriba del promedio de 200' });
  } else {
    out.push({ id: 'historia', sub: 0, razon: `Solo hay ${a.velas.length} días de precios (se necesitan 400 para 2 años): este core no cuenta.`, sinDatos: true });
  }

  // ──────── CORE: Volatilidad · importancia 12 · EXPONE: PABLO ────────
  // Datos: nivelVol en lib/strategies.ts; backend services/volatilidad.service.js (IV e IV Rank).
  // Volatilidad: nv = nivel de 0 (baratas) a 100 (caras). Con IV Rank si hay 20+ días de historia de IV
  // [Estándar: IV Rank = (IV hoy − mínima) / (máxima − mínima)]; si no, (IV/HV20 − 0.90) / (1.20 − 0.90) × 100 [Equipo]:
  // IV/HV de 0.90 o menos = 0 y de 1.20 o más = 100.
  //   PMCC → 100 − 0.7·nv (compra la LEAPS: mejor barata).
  //   Wheel → 0.8·nv + 20 (vende la put: mejor cara).
  //   Ratio → nv · Backspread → 100 − nv · Gamma → mezcla 60% "se mueve más de lo que cuesta" + 40% opciones baratas.
  // Volatilidad: IV Rank real si ya hay 20+ días de historia; si no, IV / HV20 (prima de volatilidad)
  const nv = nivelVol(a);
  const conRank = a.ivRank != null;
  const txtIv = a.ivFuente !== 'ALPACA'
    ? `Sin IV real de ${BROKER}: se usa la HV20 como IV (IV/HV = 1).`
    : conRank
      ? `IV Rank ${a.ivRank!.toFixed(0)} con ${a.ivDiasHistoria} días de historia → opciones ${nv >= 66 ? 'caras' : nv <= 33 ? 'baratas' : 'a precio normal'}.`
      : `IV / HV20 = ${f2(a.primaVol)} → opciones ${nv >= 66 ? 'caras' : nv <= 33 ? 'baratas' : 'a precio normal'}.`;
  const vol = {
    pmcc: { v: 100 - 0.7 * nv, r: `Comprar la LEAPS conviene con opciones baratas. ${txtIv}` },
    wheel: { v: nv * 0.8 + 20, r: `Vender la put conviene con opciones caras (más prima). ${txtIv}` },
    ratio_backspread: ratio === 'RATIO'
      ? { v: nv, r: `Variante RATIO (vende volatilidad): le conviene que las opciones estén caras. ${txtIv}` }
      : { v: 100 - nv, r: `Variante BACKSPREAD (compra volatilidad): le conviene que las opciones estén baratas. ${txtIv}` },
    gamma_scalping: { v: limitar(50 + 120 * (1 / a.primaVol - 1)) * 0.6 + (100 - nv) * 0.4, r: `Gana si la acción se mueve más de lo que cuestan las opciones. ${txtIv}` },
  }[id];
  out.push({ id: 'volatilidad', sub: limitar(vol.v), razon: `${vol.r} IV ${pct(a.iv)}${a.ivVencimiento ? ` (vence ${fechaCorta(a.ivVencimiento)})` : ''}, HV20 ${pct(a.hv20)}.`, formula: conRank ? 'IV Rank = (IV hoy − mínima) / (máxima − mínima) × 100' : 'nivel = (IV/HV20 − 0.90) / (1.20 − 0.90) × 100' });

  // ──────── CORE: Financiero · importancia 8 · EXPONE: SILVA ────────
  // Datos: calidadFinanciera en lib/analisis.ts; backend services/financiero.service.js (SEC).
  // Financiero: la calidad 0–100 de analisis.ts (Altman, Piotroski, P/E, deuda). PMCC y Wheel la usan tal cual
  // porque pueden quedarse con la acción; Ratio y Backspread la acercan a 50 (× 0.4) y Gamma todavía más (× 0.2).
  // Financiero (reportes anuales a la SEC)
  const q = a.calidadFinanciera;
  const fu = a.financiero;
  if (q != null && fu) {
    const fin = id === 'wheel' || id === 'pmcc' ? q : 50 + (q - 50) * (id === 'gamma_scalping' ? 0.2 : 0.4);
    out.push({ id: 'financiero', sub: limitar(fin), razon: `Altman Z ${fu.altmanZ != null ? `${fu.altmanZ.toFixed(2)} (${fu.altmanZona === 'RIESGO' ? 'zona de riesgo' : fu.altmanZona === 'SEGURA' ? 'zona segura' : 'zona gris'})` : 'no aplica'}, Piotroski ${fu.piotroski}/${fu.piotroskiEvaluados}, P/E ${fu.pe != null ? fu.pe.toFixed(1) : '—'}, deuda/EBITDA ${fu.deudaEbitda != null ? fu.deudaEbitda.toFixed(1) : '—'}${fu.capMercado != null ? `, valor de mercado ${usdCorto(fu.capMercado)} USD` : ''}. Calidad ${q.toFixed(0)}/100 (10-K al ${fechaCorta(fu.fechaReporte)}).`, formula: '0.35·Z + 0.30·F + 0.15·P/E + 0.20·deuda (solo lo que exista)' });
  } else {
    out.push({ id: 'financiero', sub: 0, razon: 'No llegaron los reportes de la SEC: este core no cuenta.', sinDatos: true });
  }

  // ──────── CORE: Liquidez · importancia 10 · EXPONE: KEVIN ────────
  // Datos: calidadLiquidez y volUsdM en lib/analisis.ts. El veto del spread > 10% está en vetos().
  // Liquidez: la calidad de analisis.ts menos 3 puntos por cada contrato extra de la estructura [Equipo]
  // (más patas = más spreads que pagar).
  // Liquidez
  const patas = plan.piernas.filter((x) => x.tipo !== 'ACCION').reduce((s, x) => s + x.cantidad, 0);
  out.push({ id: 'liquidez', sub: limitar(a.calidadLiquidez - (patas - 1) * 3), razon: `Volumen ${a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(1)} B` : `${a.volUsdM.toFixed(0)} M`} USD/día${a.spreadOpciones != null ? `, spread de las opciones en el dinero ${pct(a.spreadOpciones)}` : ''}${a.openInterest != null ? `, open interest ${miles(a.openInterest)} contratos` : ''}. ${patas} contratos por estructura.` });

  // ──────── CORE: Precio y griegas · importancia 12 · EXPONE: PABLO ────────
  // Datos: construirPlan en lib/strategies.ts (patas, primas, griegas) y blackScholes en lib/quant.ts.
  // Precio y griegas [Equipo]:
  //   PMCC  → colchón = (ancho entre strikes − débito) / débito; colchón de 0.4 (40%) o más = 100.
  //   Wheel → rendimiento anualizado de la prima sobre el colateral; 30% al año o más = 100.
  //   Ratio → 50 + (crédito / pérdida máx) × 150.
  //   Gamma → movimiento esperado (IV × √(días/365)) / movimiento necesario para cubrir el costo × 60.
  // Precio y griegas: eficiencia de la estructura con los precios reales de la cadena
  let bs = 50;
  let bsR = '';
  if (id === 'pmcc') {
    const ancho = plan.strikePrincipal - (plan.strikeSecundario ?? 0);
    const debito = -plan.netoPorContrato / 100;
    const colchon = (ancho - debito) / debito;
    bs = limitar((colchon / 0.4) * 100);
    bsR = `Colchón = (ancho ${f2(ancho)} − débito ${f2(debito)}) / débito = ${f2(colchon)}. LEAPS Δ ${f2(plan.piernas[0].delta)}.`;
  } else if (id === 'wheel') {
    const rend = (plan.piernas[0].prima / plan.strikePrincipal) * (365 / Math.max(plan.dteFin, 1));
    bs = limitar((rend / 0.3) * 100);
    bsR = `Rendimiento anualizado sobre colateral = ${f2(plan.piernas[0].prima)} / ${f2(plan.strikePrincipal)} × 365/${plan.dteFin} = ${pct(rend)}.`;
  } else if (id === 'ratio_backspread') {
    const credito = plan.netoPorContrato / 100;
    const perdida = typeof plan.maxPerdida === 'number' ? Math.abs(plan.maxPerdida) / 100 : plan.spot * 0.1;
    bs = limitar(50 + (credito / Math.max(perdida, 0.01)) * 150);
    bsR = `Crédito neto ${f2(credito)} contra pérdida máx ${typeof plan.maxPerdida === 'number' ? f2(perdida) : 'ilimitada'} por acción.`;
  } else {
    const necesario = -plan.netoPorContrato / 100 / plan.spot;
    const esperado = a.iv * Math.sqrt(plan.dteFin / 365);
    bs = limitar((esperado / necesario) * 60);
    bsR = `Movimiento necesario ${pct(necesario)} vs esperado σ√T ${pct(esperado)}; Γ ${plan.griegas.gamma.toFixed(2)}, Θ ${plan.griegas.theta.toFixed(0)} USD/día.`;
  }
  if (!plan.cotizado) bsR += ' Ojo: alguna pata no tiene precio real en la cadena.';
  out.push({ id: 'bs', sub: bs, razon: bsR });

  // ──────── CORE: Monte Carlo · importancia 12 · EXPONE: (por asignar) ────────
  // Datos: monteCarlo en lib/strategies.ts.
  // Monte Carlo: % de 4,000 caminos simulados del precio que terminan ganando × 100 (ver strategies.ts).
  // Monte Carlo
  out.push({ id: 'montecarlo', sub: limitar(mc.probabilidad * 100), razon: `${mc.ganadoras.toLocaleString('en-US')} de ${mc.trayectorias.toLocaleString('en-US')} caminos terminan con ganancia; resultado promedio ${mc.plPromedio >= 0 ? '+' : ''}${mc.plPromedio.toFixed(0)} USD.`, formula: 'calificación = probabilidad × 100' });

  // ──────── CORE: Backtesting · importancia 6 · EXPONE: (por asignar) ────────
  // Datos: backtest en lib/strategies.ts.
  // Backtesting: % de ventanas del pasado en que la misma estructura habría ganado × 100 (ver strategies.ts).
  // Backtesting
  out.push({ id: 'backtest', sub: limitar(bt.acierto * 100), razon: `${bt.ganadoras} de ${bt.operaciones} ventanas de ${bt.diasHabiles} días hábiles habrían ganado (${pct(bt.acierto, 0)}).` });

  return out.map((x) => ({ ...x, sub: Number(x.sub.toFixed(1)) }));
};

// FIC: Reglas de veto (se aplican antes del ranking): una estrategia vetada no se recomienda.
// FIC: Veto rules applied before ranking.
// VETOS: si alguno se cumple, la estrategia sale BLOQUEADA.
//   Altman Z < 1.81 (Wheel, PMCC) [Estándar: zona de riesgo de quiebra de Altman].
//   Spread > 10% (todas) [Equipo]: la opción es ilíquida, entrar y salir cuesta demasiado.
//   Noticias ALTO y tono < −0.2 (Wheel) [Equipo].
//   Ratio 1×2 con pérdida ilimitada: el broker rechaza la call descubierta en paper.
//   PMCC: no subió en 2 años, cayó más de 50%, ancho ≤ débito, o la LEAPS vence en menos de 365 días
//   [Estándar de la estrategia: una LEAPS es una opción de más de un año].
const vetos = (a: Analisis, id: StrategyId, plan: Plan): string[] => {
  const v: string[] = [];
  const z = a.financiero?.altmanZ;
  if ((id === 'wheel' || id === 'pmcc') && z != null && z < 1.81) v.push(`Altman Z ${z.toFixed(2)} < 1.81 (reportes a la SEC): riesgo financiero, no conviene quedarse con la acción.`);
  if (a.spreadOpciones != null && a.spreadOpciones > 0.1) v.push(`Spread de las opciones en el dinero de ${pct(a.spreadOpciones)} (más de 10%): ilíquida.`);
  if (id === 'wheel' && a.nivelNoticias === 'ALTO' && a.tonoNoticias < -0.2) v.push('Noticias fuertes y negativas: The Wheel se descarta.');
  if (id === 'ratio_backspread' && varianteDelPlan(a, plan) === 'RATIO' && plan.maxPerdida === 'ILIMITADA') v.push('Ratio 1×2 deja una call vendida descubierta: ' + BROKER + ' la rechaza en paper.');
  // Misma regla que el recomendador del PMCC: en 2 años debe haber subido y sin caídas de más de 50%
  if (id === 'pmcc' && a.historia && a.historia.rendimiento <= 0) v.push(`PMCC: en 2 años no subió (${pct(a.historia.rendimiento)}).`);
  if (id === 'pmcc' && a.historia && a.historia.caidaMax < -0.5) v.push(`PMCC: en 2 años llegó a caer ${pct(-a.historia.caidaMax)} desde un máximo.`);
  if (id === 'pmcc') {
    const debito = -plan.netoPorContrato / 100;
    const ancho = plan.strikePrincipal - (plan.strikeSecundario ?? 0);
    if (ancho <= debito) v.push(`PMCC: la distancia entre strikes (${f2(ancho)}) no supera el débito (${f2(debito)}); si la acción sube se pierde dinero.`);
    const leaps = plan.piernas.find((p) => p.accion === 'COMPRA');
    if (leaps && diasEntre(plan.hoy, leaps.vence) < 365) v.push('PMCC: la LEAPS debe vencer en más de un año.');
  }
  return v;
};

export interface Precalculo {
  plan: Plan;
  mc: ResultadoMC;
  backtest: ResultadoBacktest;
  puntajes: CorePuntaje[];
  vetos: string[];
}

// Memoria por análisis (cada análisis es un objeto nuevo cuando cambian sus datos, así nunca se mezclan)
const memo = new WeakMap<Analisis, Map<string, Precalculo>>();

/** Plan + Monte Carlo + backtest + sub-puntajes (no dependen de los pesos, se guardan en memoria). */
// precalcular: arma el plan, corre Monte Carlo y backtest y calcula las calificaciones. Se guarda en memoria
// porque no depende de los checkboxes ni de las importancias.
export const precalcular = (a: Analisis, id: StrategyId, override?: Parameters<typeof construirPlan>[2]): Precalculo => {
  const clave = `${id}|${JSON.stringify(override ?? {})}`;
  let porA = memo.get(a);
  if (!porA) { porA = new Map(); memo.set(a, porA); }
  const g = porA.get(clave);
  if (g) return g;
  const plan = construirPlan(a, id, override);
  const mc = monteCarlo(plan);
  const bt = backtest(a, plan);
  const r = { plan, mc, backtest: bt, puntajes: puntajes(a, id, plan, mc, bt), vetos: vetos(a, id, plan) };
  porA.set(clave, r);
  return r;
};

/** Aplica los pesos y los cores activos: aquí se obtiene la compatibilidad (los cores sin datos no cuentan). */
// evaluar: aplica checkboxes e importancias.
//   compatibilidad = Σ(calificación × importancia) / Σ importancias de los cores ACTIVOS y CON DATOS.
//   Estado [Equipo]: BLOQUEADA si hay veto · OPERABLE si compatibilidad ≥ 62 y Monte Carlo ≥ 50% ·
//   VIGILAR si ≥ 50 · NO_RECOMENDADA si menos.
export const evaluar = (a: Analisis, id: StrategyId, config: Record<string, CoreConfig>, override?: Parameters<typeof construirPlan>[2]): Evaluacion => {
  const pre = precalcular(a, id, override);
  let sumaPesos = 0;
  let sumaPonderada = 0;
  const coresActivos: string[] = [];
  for (const p of pre.puntajes) {
    const c = config[p.id];
    if (!c?.activo || c.peso <= 0) continue;
    coresActivos.push(p.id);
    if (p.sinDatos) continue;
    sumaPesos += c.peso;
    sumaPonderada += c.peso * p.sub;
  }
  // Sin ningún core activo (o todos sin datos) no hay compatibilidad que medir: la estrategia se califica solo con
  // las reglas de seguridad (vetos) y la probabilidad de ganar del Monte Carlo. Antes daba compatibilidad 0 →
  // NO_RECOMENDADA → rojo, y al apagar los cores desaparecían todas las recomendaciones.
  const sinCores = sumaPesos === 0;
  const compatibilidad = sumaPesos ? sumaPonderada / sumaPesos : 0;
  const prob = pre.mc.probabilidad;
  const estado: Evaluacion['estado'] = pre.vetos.length
    ? 'BLOQUEADA'
    : sinCores
      ? (prob >= 0.5 ? 'OPERABLE' : 'VIGILAR')
      : compatibilidad >= 62 && prob >= 0.5
        ? 'OPERABLE'
        : compatibilidad >= 50
          ? 'VIGILAR'
          : 'NO_RECOMENDADA';
  return {
    ticker: a.perfil.ticker, estrategia: id, plan: pre.plan, mc: pre.mc, backtest: pre.backtest, puntajes: pre.puntajes,
    compatibilidad, sumaPesos, sumaPonderada, vetos: pre.vetos, estado, sinCores, coresActivos,
  };
};

