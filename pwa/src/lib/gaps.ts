// FIC: Gaps de precio: días en que la vela ABRE separada del cierre del día anterior por GAP_MIN (2%) o más. Es la
// misma regla y el mismo umbral que la razón "gap de precio" de la actividad inusual (lib/actividad.ts), así que la
// gráfica y las flechas dicen lo mismo. Un fin de semana o feriado no es un gap por sí solo: solo cuenta el salto
// entre el cierre de la vela anterior y la apertura de la siguiente, sin importar cuántos días haya en medio.
// "Rellenado" = después del gap el precio regresó al cierre previo (el mínimo bajó a él en un gap alcista, o el máximo
// subió a él en uno bajista), contando el mismo día del gap.
// FIC: Price-gap detection (open vs previous close ≥ 2%), with fill date.
import type { Vela } from '../types/screener';
import { GAP_MIN } from './actividad';

export interface Gap {
  /** Índice de la vela que abrió con gap */
  idx: number;
  fecha: string;
  cierrePrevio: number;
  apertura: number;
  /** apertura / cierre previo − 1 */
  pct: number;
  tipo: 'ALCISTA' | 'BAJISTA';
  /** Fecha en que el precio regresó al cierre previo; null = sigue abierto */
  rellenado: string | null;
}

export const detectarGaps = (velas: Pick<Vela, 'fecha' | 'o' | 'h' | 'l' | 'c'>[], umbral = GAP_MIN): Gap[] => {
  const out: Gap[] = [];
  for (let i = 1; i < velas.length; i++) {
    const prev = velas[i - 1].c;
    if (!(prev > 0)) continue;
    const pct = velas[i].o / prev - 1;
    if (Math.abs(pct) < umbral) continue;
    const alcista = pct > 0;
    let rellenado: string | null = null;
    for (let j = i; j < velas.length; j++) {
      if (alcista ? velas[j].l <= prev : velas[j].h >= prev) { rellenado = velas[j].fecha; break; }
    }
    out.push({ idx: i, fecha: velas[i].fecha, cierrePrevio: prev, apertura: velas[i].o, pct, tipo: alcista ? 'ALCISTA' : 'BAJISTA', rellenado });
  }
  return out;
};

/** Texto corto para la gráfica: "GAP ↑ +3.1%" / "GAP ↓ −2.8%". */
export const etiquetaGap = (g: Gap): string => `GAP ${g.pct > 0 ? '↑ +' : '↓ −'}${(Math.abs(g.pct) * 100).toFixed(1)}%`;
