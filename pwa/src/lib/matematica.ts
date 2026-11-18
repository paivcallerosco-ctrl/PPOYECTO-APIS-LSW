// FIC: Matemática compartida por los cores de la gráfica: promedios, rango verdadero (ATR) y volatilidad histórica.
// Los cores (indicadores, tendencia, soportes y resistencias…) NO se importan entre sí: lo que necesitan en común vive aquí.
// FIC: Shared math for the chart cores; the cores never import each other.
import type { Vela } from '../types/screener';

export const sma = (xs: number[], n: number): (number | null)[] =>
  xs.map((_, i) => (i + 1 < n ? null : xs.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));

export const ema = (xs: number[], n: number): number[] => {
  const k = 2 / (n + 1);
  const out: number[] = [];
  xs.forEach((x, i) => out.push(i === 0 ? x : x * k + out[i - 1] * (1 - k)));
  return out;
};

export const atr = (velas: Vela[], n = 14): number => {
  const tr = velas.slice(1).map((v, i) => Math.max(v.h - v.l, Math.abs(v.h - velas[i].c), Math.abs(v.l - velas[i].c)));
  const ult = tr.slice(-n);
  return ult.reduce((a, b) => a + b, 0) / ult.length;
};

/** Volatilidad histórica anualizada con rendimientos logarítmicos. */
export const volHistorica = (cierres: number[], n = 20): number => {
  const r = cierres.slice(-n - 1).map((c, i, a) => (i === 0 ? 0 : Math.log(c / a[i - 1]))).slice(1);
  const media = r.reduce((a, b) => a + b, 0) / r.length;
  const varianza = r.reduce((a, b) => a + (b - media) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varianza * 252);
};
