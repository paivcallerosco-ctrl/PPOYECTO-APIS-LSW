// FIC: Core de TENDENCIA: media de 20 días contra la de 50, sus cruces de compra y venta, fuerza de la tendencia (ADX 14)
// y qué tan estirado está el precio (Bollinger 20/2). No importa otro core (solo matemática compartida).
// FIC: Trend core: SMA20/SMA50 and crossovers, ADX and Bollinger.
import type { Cruce, Vela } from '../types/screener';
import { ema } from './matematica';

/** Parámetros fijos que la interfaz muestra tal cual. */
export const PARAMETROS_TENDENCIA = { mediaCorta: 20, mediaLarga: 50, adx: 14, bollinger: { periodo: 20, desviaciones: 2 } } as const;

export const adx = (velas: Vela[], n = 14): number => {
  const dmMas: number[] = [];
  const dmMenos: number[] = [];
  const tr: number[] = [];
  for (let i = 1; i < velas.length; i++) {
    const sube = velas[i].h - velas[i - 1].h;
    const baja = velas[i - 1].l - velas[i].l;
    dmMas.push(sube > baja && sube > 0 ? sube : 0);
    dmMenos.push(baja > sube && baja > 0 ? baja : 0);
    tr.push(Math.max(velas[i].h - velas[i].l, Math.abs(velas[i].h - velas[i - 1].c), Math.abs(velas[i].l - velas[i - 1].c)));
  }
  const suave = (xs: number[]) => ema(xs, n * 2 - 1);
  const trS = suave(tr);
  const mas = suave(dmMas).map((x, i) => (100 * x) / trS[i]);
  const menos = suave(dmMenos).map((x, i) => (100 * x) / trS[i]);
  const dx = mas.map((m, i) => (100 * Math.abs(m - menos[i])) / Math.max(m + menos[i], 1e-9));
  const serie = suave(dx);
  return serie[serie.length - 1];
};

export const bollingerPctB = (cierres: number[], n = 20, k = 2): number => {
  const ult = cierres.slice(-n);
  const media = ult.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(ult.reduce((a, b) => a + (b - media) ** 2, 0) / n);
  const sup = media + k * sd;
  const inf = media - k * sd;
  return (cierres[cierres.length - 1] - inf) / Math.max(sup - inf, 1e-9);
};

/** Tendencia −1…+1: 75% por la razón SMA20/SMA50 y 25% por si el precio está arriba o abajo de la SMA20. */
export const puntajeTendencia = (m20: number, m50: number, spot: number): number =>
  Math.max(-1, Math.min(1, Math.tanh((m20 / m50 - 1) * 12) * 0.75 + (spot > m20 ? 0.25 : -0.25)));

// FIC: Señales de cruce SMA20/SMA50: arriba = COMPRA, abajo = VENTA. Se ignoran cruces a menos de 5 días del anterior.
// FIC: SMA20/SMA50 crossover signals, debounced by 5 bars.
export const crucesMedias = (velas: Vela[], m20: (number | null)[], m50: (number | null)[]): Cruce[] => {
  const out: Cruce[] = [];
  for (let i = 1; i < velas.length; i++) {
    const a0 = m20[i - 1];
    const b0 = m50[i - 1];
    const a1 = m20[i];
    const b1 = m50[i];
    if (a0 == null || b0 == null || a1 == null || b1 == null) continue;
    const prev = out[out.length - 1];
    if (prev && i - prev.idx < 5) continue;
    if (a0 <= b0 && a1 > b1) out.push({ idx: i, tipo: 'COMPRA', precio: velas[i].l, motivo: 'SMA20 cruza arriba de SMA50' });
    if (a0 >= b0 && a1 < b1) out.push({ idx: i, tipo: 'VENTA', precio: velas[i].h, motivo: 'SMA20 cruza abajo de SMA50' });
  }
  return out;
};
