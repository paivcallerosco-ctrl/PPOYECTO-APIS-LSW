// FIC: Razones de la actividad inusual de opciones que se muestran en las flechas ▲/▼ de la gráfica, en la tabla y en la
// bitácora. Las razones del contrato las calcula el backend (actividadOpciones.service.js → razones[]); aquí solo se
// agrega el GAP de precio del día, que sale de las velas diarias reales que la PWA ya tiene (no cuesta otra petición).
// FIC: Unusual-activity reasons (backend reasons + today's price gap from daily bars).
import type { ContratoInusual, Vela } from '../types/screener';

/** Gap mínimo para mencionarlo: la apertura de hoy se separa ≥ 2% del cierre anterior (salto de precio notable). */
export const GAP_MIN = 0.02;

/** Gap del último día: apertura de la última vela contra el cierre de la anterior. null si no hay dos velas. */
export const gapDelDia = (velas: Vela[]): number | null => {
  if (velas.length < 2) return null;
  const prev = velas[velas.length - 2].c;
  return prev > 0 ? velas[velas.length - 1].o / prev - 1 : null;
};

/** Texto del gap si es notable (|gap| ≥ GAP_MIN); null si no. */
export const razonGap = (velas: Vela[]): string | null => {
  const g = gapDelDia(velas);
  if (g == null || Math.abs(g) < GAP_MIN) return null;
  return `gap de precio hoy ${g > 0 ? '+' : '−'}${(Math.abs(g) * 100).toFixed(1)}% (apertura vs cierre anterior)`;
};

/**
 * Todas las razones de un contrato: las del backend + el gap del día. Si el backend es viejo y no manda razones,
 * se arma la regla base con el ratio que sí llega (nunca se inventan datos).
 */
export const razonesDe = (c: ContratoInusual, velas: Vela[]): string[] => {
  const base = c.razones.length ? c.razones : c.ratio != null ? [`volumen ${c.ratio.toFixed(1)}× el open interest`] : [];
  const gap = razonGap(velas);
  return gap ? [...base, gap] : base;
};
