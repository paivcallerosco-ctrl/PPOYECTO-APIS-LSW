// FIC: Indicadores técnicos con los parámetros canónicos del proyecto (RSI 14, MACD 12/26/9, EMA 20, ADX 14,
// Bollinger 20/2) y detección de soportes/resistencias por pivotes agrupados con tolerancia por ATR.
// FIC: Technical indicators with the project's canonical parameters plus pivot-based support/resistance.
import type { Cruce, Nivel, Vela } from '../types/screener';

export const sma = (xs: number[], n: number): (number | null)[] =>
  xs.map((_, i) => (i + 1 < n ? null : xs.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));

export const ema = (xs: number[], n: number): number[] => {
  const k = 2 / (n + 1);
  const out: number[] = [];
  xs.forEach((x, i) => out.push(i === 0 ? x : x * k + out[i - 1] * (1 - k)));
  return out;
};

export const rsi = (cierres: number[], n = 14): number => {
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
  const rapida = ema(cierres, 12);
  const lenta = ema(cierres, 26);
  const linea = rapida.map((x, i) => x - lenta[i]);
  const senal = ema(linea, 9);
  return linea[linea.length - 1] - senal[senal.length - 1];
};

export const atr = (velas: Vela[], n = 14): number => {
  const tr = velas.slice(1).map((v, i) => Math.max(v.h - v.l, Math.abs(v.h - velas[i].c), Math.abs(v.l - velas[i].c)));
  const ult = tr.slice(-n);
  return ult.reduce((a, b) => a + b, 0) / ult.length;
};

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

/** Volatilidad histórica anualizada con rendimientos logarítmicos. */
export const volHistorica = (cierres: number[], n = 20): number => {
  const r = cierres.slice(-n - 1).map((c, i, a) => (i === 0 ? 0 : Math.log(c / a[i - 1]))).slice(1);
  const media = r.reduce((a, b) => a + b, 0) / r.length;
  const varianza = r.reduce((a, b) => a + (b - media) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varianza * 252);
};

// FIC: Soportes y resistencias: pivotes (ventana 3), agrupados si caen dentro de 0.6×ATR; la fuerza crece con los toques.
// FIC: S/R levels: pivots (window 3) clustered within 0.6×ATR; strength grows with touches.
export const nivelesSR = (velas: Vela[], ventana = 3): { soportes: Nivel[]; resistencias: Nivel[] } => {
  const tol = atr(velas) * 0.6;
  const spot = velas[velas.length - 1].c;
  const candidatos: number[] = [];
  for (let i = ventana; i < velas.length - ventana; i++) {
    const tramo = velas.slice(i - ventana, i + ventana + 1);
    if (tramo.every((v) => v.h <= velas[i].h)) candidatos.push(velas[i].h);
    if (tramo.every((v) => v.l >= velas[i].l)) candidatos.push(velas[i].l);
  }
  candidatos.sort((a, b) => a - b);
  const grupos: number[][] = [];
  for (const p of candidatos) {
    const g = grupos[grupos.length - 1];
    if (g && p - g[g.length - 1] <= tol) g.push(p);
    else grupos.push([p]);
  }
  const niveles = grupos
    .filter((g) => g.length >= 2)
    .map((g) => {
      const precio = g.reduce((a, b) => a + b, 0) / g.length;
      return { precio, toques: g.length, fuerza: Math.min(1, g.length / 5) };
    });
  const soportes = niveles
    .filter((n) => n.precio < spot)
    .sort((a, b) => b.precio - a.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'SOPORTE' as const }));
  const resistencias = niveles
    .filter((n) => n.precio > spot)
    .sort((a, b) => a.precio - b.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'RESISTENCIA' as const }));
  return { soportes, resistencias };
};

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
