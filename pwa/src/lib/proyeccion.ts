// FIC: Cono de proyección del precio (solo VISUAL, no es un core y no cambia ninguna calificación). Usa el MISMO
// modelo del core Monte Carlo (lib/strategies.ts → monteCarlo): movimiento browniano geométrico con la IV real,
// r = 5% y semilla fija por ticker (reproducible). Aquí se simula día por día hasta el vencimiento del contrato y
// se guardan los percentiles 10, 50 y 90 del precio de cada día hábil futuro: la gráfica dibuja la línea del 50% y
// la banda 10–90% en la zona futura (a la derecha de HOY). Es una proyección, no un pronóstico.
// FIC: Monte Carlo price cone (P10/P50/P90 per future trading day), visual only.
import { TASA } from './quant';
import { diasEntre } from './dates';
import { generador, normal, semillaDe } from './random';

/** Trayectorias del cono: 2,000 (la mitad del core) bastan para percentiles estables al 1% y se calcula en milisegundos. */
export const TRAYECTORIAS_CONO = 2000;

export interface PuntoProyeccion {
  fecha: string;
  /** Años desde hoy (días de calendario / 365, igual que el core Monte Carlo) */
  t: number;
  p10: number;
  p50: number;
  p90: number;
}

/** Percentil q (0–1) de una lista YA ORDENADA, con interpolación lineal. */
export const percentil = (orden: number[], q: number): number => {
  if (!orden.length) return NaN;
  const pos = (orden.length - 1) * q;
  const i = Math.floor(pos);
  const f = pos - i;
  return i + 1 < orden.length ? orden[i] * (1 - f) + orden[i + 1] * f : orden[i];
};

/**
 * Cono de proyección: para cada fecha futura (ordenadas, después de `hoy`) los percentiles 10/50/90 del precio.
 * S_{k+1} = S_k · e^((r − σ²/2)·Δt + σ·√Δt·Z), Δt = días de calendario entre fechas / 365. Sin fechas → [].
 */
export const proyeccionPrecio = (spot: number, iv: number, hoy: string, fechas: string[], semilla: string, trayectorias = TRAYECTORIAS_CONO): PuntoProyeccion[] => {
  const futuras = fechas.filter((f) => f > hoy);
  if (!futuras.length || !(spot > 0) || !(iv > 0)) return [];
  const rand = generador(semillaDe(semilla, 7));
  const pasos = futuras.map((f, k) => (diasEntre(k ? futuras[k - 1] : hoy, f)) / 365);
  const precios: number[][] = futuras.map(() => new Array<number>(trayectorias));
  for (let n = 0; n < trayectorias; n++) {
    let s = spot;
    for (let k = 0; k < pasos.length; k++) {
      const dt = pasos[k];
      s *= Math.exp((TASA - 0.5 * iv * iv) * dt + iv * Math.sqrt(dt) * normal(rand));
      precios[k][n] = s;
    }
  }
  return futuras.map((fecha, k) => {
    const orden = precios[k].sort((a, b) => a - b);
    return { fecha, t: diasEntre(hoy, fecha) / 365, p10: percentil(orden, 0.1), p50: percentil(orden, 0.5), p90: percentil(orden, 0.9) };
  });
};
