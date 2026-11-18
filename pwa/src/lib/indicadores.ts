// FIC: Core de INDICADORES: solo RSI, MACD y ATR, con parámetros fijos que la interfaz muestra tal cual.
// No importa otro core (solo matemática compartida). La tendencia, el ADX y Bollinger son del core de tendencia.
// FIC: Indicators core: RSI, MACD and ATR with fixed, visible parameters.
import type { SenalIndicador, Vela } from '../types/screener';
import { ema } from './matematica';

/** Parámetros fijos (guía §4.1.4): se escriben en la interfaz para que el usuario sepa exactamente qué se calcula. */
export const PARAMETROS_INDICADORES = { rsi: 14, macd: { rapida: 12, lenta: 26, senal: 9 }, atr: 14 } as const;
export const TEXTO_PARAMETROS_INDICADORES = `RSI ${PARAMETROS_INDICADORES.rsi} · MACD ${PARAMETROS_INDICADORES.macd.rapida}/${PARAMETROS_INDICADORES.macd.lenta}/${PARAMETROS_INDICADORES.macd.senal} · ATR ${PARAMETROS_INDICADORES.atr}`;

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
export const momentum = (valorRsi: number, histogramaMacd: number, spot: number): number =>
  Math.max(-1, Math.min(1, ((valorRsi - 50) / 25) * 0.5 + Math.tanh(histogramaMacd / (spot * 0.004)) * 0.5));

/**
 * Señales con fecha del core de indicadores (las que se dibujan con su ojito y salen en la bitácora):
 * RSI entra a sobrecompra (≥ 70) o a sobreventa (≤ 30) y el histograma del MACD cambia de signo.
 * Se ignora una señal del mismo tipo a menos de 5 velas de la anterior. El ATR no da señales: es un valor vigente.
 */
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
    if (hist[i - 1] <= 0 && hist[i] > 0) poner(i, 'MACD_ALCISTA', 'El histograma del MACD pasa a positivo', hist[i]);
    if (hist[i - 1] >= 0 && hist[i] < 0) poner(i, 'MACD_BAJISTA', 'El histograma del MACD pasa a negativo', hist[i]);
  }
  return out.sort((x, y) => x.idx - y.idx);
};
