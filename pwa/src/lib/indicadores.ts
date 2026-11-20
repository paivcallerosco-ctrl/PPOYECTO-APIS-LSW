// =====================================================================================================
// ARCHIVO: pwa/src/lib/indicadores.ts  →  CORE DE INDICADORES (RSI, MACD, ATR)
// -----------------------------------------------------------------------------------------------------
// EXPONE: CUATE · importancia 6. La calificación por estrategia está en lib/cores.ts → "CORE: Indicadores".
// QUÉ HACE: calcula RSI 14 y MACD 12/26/9, los junta en un "momentum" de −1 a +1 y detecta las señales con fecha
// (rombos de la gráfica y filas de la bitácora). El ATR 14 está en matematica.ts. Tendencia, ADX y Bollinger son
// del core de tendencia: este archivo no importa otro core.
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================
import type { SenalIndicador, Vela } from '../types/screener';
import { VELAS_CONFIRMACION, confirmar, ema } from './matematica';

/** Parámetros fijos (guía §4.1.4): se escriben en la interfaz para que el usuario sepa exactamente qué se calcula. */
// Parámetros fijos [Estándar]: RSI 14 (J. Welles Wilder, 1978), MACD 12/26/9 (Gerald Appel), ATR 14 (Wilder).
// Se escriben en la interfaz para que el usuario sepa exactamente qué se calcula (lo pidió el profe).
export const PARAMETROS_INDICADORES = { rsi: 14, macd: { rapida: 12, lenta: 26, senal: 9 }, atr: 14 } as const;
export const TEXTO_PARAMETROS_INDICADORES = `RSI ${PARAMETROS_INDICADORES.rsi} · MACD ${PARAMETROS_INDICADORES.macd.rapida}/${PARAMETROS_INDICADORES.macd.lenta}/${PARAMETROS_INDICADORES.macd.senal} · ATR ${PARAMETROS_INDICADORES.atr}`;

// rsi (Relative Strength Index, Wilder) [Estándar]: de 0 a 100.
//   1. Promedio de subidas y de bajadas de los primeros 14 días.
//   2. Desde ahí, suavizado de Wilder: promedio = (promedio anterior × 13 + cambio de hoy) / 14.
//   3. RSI = 100 − 100 / (1 + subidas promedio / bajadas promedio).
// Lectura [Estándar]: 70 o más = sobrecompra (subió muy rápido), 30 o menos = sobreventa (bajó muy rápido).
export const rsi = (cierres: number[], n: number = PARAMETROS_INDICADORES.rsi): number => {
  let ganancia = 0;
  let perdida = 0;
  for (let i = 1; i <= n; i++) {
    const d = cierres[i] - cierres[i - 1];
    if (d > 0) ganancia += d;
    else perdida -= d;
  }
  ganancia /= n;
  perdida /= n;
  for (let i = n + 1; i < cierres.length; i++) {
    const d = cierres[i] - cierres[i - 1];
    ganancia = (ganancia * (n - 1) + Math.max(d, 0)) / n;
    perdida = (perdida * (n - 1) + Math.max(-d, 0)) / n;
  }
  return perdida === 0 ? 100 : 100 - 100 / (1 + ganancia / perdida);
};

// macdHistograma (Appel) [Estándar 12/26/9]:
//   línea MACD = EMA 12 − EMA 26 (diferencia entre el promedio rápido y el lento).
//   señal      = EMA 9 de la línea MACD.
//   histograma = línea MACD − señal: positivo = impulso al alza, negativo = impulso a la baja.
// Regresa el histograma de la última vela (hoy).
export const macdHistograma = (cierres: number[]): number => {
  const rapida = ema(cierres, PARAMETROS_INDICADORES.macd.rapida);
  const lenta = ema(cierres, PARAMETROS_INDICADORES.macd.lenta);
  const linea = rapida.map((x, i) => x - lenta[i]);
  const senal = ema(linea, PARAMETROS_INDICADORES.macd.senal);
  return linea[linea.length - 1] - senal[senal.length - 1];
};

/**
 * Momentum −1…+1 que usa la calificación: mitad RSI (50 ± 25 = ±1) y mitad histograma MACD (±0.4% del precio ≈ ±0.76).
 * Solo usa RSI y MACD; el ATR no suma (mide cuánto se mueve, no hacia dónde).
 */
// momentum de −1 a +1 [Equipo]:
//   mitad RSI:  (RSI − 50) / 25 → RSI 75 = +1, RSI 50 = 0, RSI 25 = −1.
//   mitad MACD: tanh(histograma / (0.4% del precio)) → un histograma de 0.4% del precio da tanh(1) ≈ 0.76.
//   Se divide entre el precio para que funcione igual en una acción de $20 y en una de $500.
// Ejemplo RCL: RSI 56.3 y MACD negativo → momentum −0.34.
export const momentum = (valorRsi: number, histogramaMacd: number, spot: number): number =>
  Math.max(-1, Math.min(1, ((valorRsi - 50) / 25) * 0.5 + Math.tanh(histogramaMacd / (spot * 0.004)) * 0.5));

/**
 * Señales con fecha del core de indicadores (las que se dibujan con su ojito y salen en la bitácora):
 * RSI entra a sobrecompra (≥ 70) o a sobreventa (≤ 30) y el histograma del MACD cambia de signo.
 * Se ignora una señal del mismo tipo a menos de 5 velas de la anterior. El ATR no da señales: es un valor vigente.
 */
// senalesIndicadores: las señales con fecha (rombos) de los últimos datos:
//   RSI_SOBRECOMPRA: el RSI cruza hacia arriba de 70 → señal de venta.
//   RSI_SOBREVENTA:  el RSI cruza hacia abajo de 30  → señal de compra.
//   MACD_ALCISTA:    el histograma pasa de negativo a positivo → compra.
//   MACD_BAJISTA:    el histograma pasa de positivo a negativo → venta.
// Se ignora una señal del mismo tipo a menos de 5 velas de la anterior [Equipo]. Necesita al menos 26 + 9 = 35 velas
// para que el MACD sea válido.
export const senalesIndicadores = (velas: Vela[]): SenalIndicador[] => {
  const c = velas.map((v) => v.c);
  const n = PARAMETROS_INDICADORES.rsi;
  if (c.length < Math.max(n + 2, PARAMETROS_INDICADORES.macd.lenta + PARAMETROS_INDICADORES.macd.senal)) return [];
  // RSI de Wilder en cada vela
  const serieRsi: (number | null)[] = c.map(() => null);
  let g = 0;
  let p = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else p -= d; }
  g /= n; p /= n;
  serieRsi[n] = p === 0 ? 100 : 100 - 100 / (1 + g / p);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    p = (p * (n - 1) + Math.max(-d, 0)) / n;
    serieRsi[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p);
  }
  // Histograma MACD en cada vela
  const { rapida, lenta, senal } = PARAMETROS_INDICADORES.macd;
  const emaLenta = ema(c, lenta);
  const linea = ema(c, rapida).map((x, i) => x - emaLenta[i]);
  const sen = ema(linea, senal);
  const hist = linea.map((x, i) => x - sen[i]);

  // valor de cada señal: el RSI en las de RSI y el histograma en las de MACD (se muestra en la bitácora).
  const out: SenalIndicador[] = [];
  const ultima: Record<string, number> = {};
  const poner = (idx: number, tipo: SenalIndicador['tipo'], motivo: string, valor: number) => {
    if (ultima[tipo] != null && idx - ultima[tipo] < 5) return;
    ultima[tipo] = idx;
    out.push({ idx, tipo, precio: c[idx], valor, motivo });
  };
  for (let i = Math.max(n + 1, lenta + senal); i < c.length; i++) {
    const r0 = serieRsi[i - 1];
    const r1 = serieRsi[i];
    if (r0 != null && r1 != null) {
      if (r0 < 70 && r1 >= 70) poner(i, 'RSI_SOBRECOMPRA', `RSI ${n} entra a sobrecompra (${r1.toFixed(0)})`, r1);
      if (r0 > 30 && r1 <= 30) poner(i, 'RSI_SOBREVENTA', `RSI ${n} entra a sobreventa (${r1.toFixed(0)})`, r1);
    }
    // MACD = cruce de la línea MACD con su señal: igual que las medias, se marca en la vela de confirmación
    // (VELAS_CONFIRMACION después) y solo si el histograma se quedó del mismo lado todas esas velas.
    if (hist[i - 1] <= 0 && hist[i] > 0) {
      const j = confirmar(i, VELAS_CONFIRMACION, c.length, (k) => hist[k] > 0);
      if (j != null) poner(j, 'MACD_ALCISTA', `El histograma del MACD pasó a positivo y se sostuvo ${VELAS_CONFIRMACION} velas`, hist[j]);
    }
    if (hist[i - 1] >= 0 && hist[i] < 0) {
      const j = confirmar(i, VELAS_CONFIRMACION, c.length, (k) => hist[k] < 0);
      if (j != null) poner(j, 'MACD_BAJISTA', `El histograma del MACD pasó a negativo y se sostuvo ${VELAS_CONFIRMACION} velas`, hist[j]);
    }
  }
  return out.sort((x, y) => x.idx - y.idx);
};
