// FIC: Razones de la actividad inusual de opciones que se muestran en las flechas ▲/▼ de la gráfica, en la tabla y en la
// bitácora. Las razones del contrato las calcula el backend (actividadOpciones.service.js → razones[]); aquí solo se
// agrega el GAP de precio del día, que sale de las velas diarias reales que la PWA ya tiene (no cuesta otra petición).
// FIC: Unusual-activity reasons (backend reasons + today's price gap from daily bars).
import type { ActividadOpciones, ContratoInusual, RazonDetalle, Vela } from '../types/screener';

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
 * ¿El gap de HOY es razón de este contrato? Regla [Equipo]: los contratos de la lista se negociaron hoy (el día del
 * gap) y el gap cuenta solo si va en la MISMA dirección que el contrato: gap bajista ↔ PUT (apuesta a la baja),
 * gap alcista ↔ CALL (apuesta al alza). Un put con gap alcista no se marca por el gap.
 */
export const gapAplica = (c: Pick<ContratoInusual, 'tipo'>, velas: Vela[]): boolean => {
  const g = gapDelDia(velas);
  if (g == null || Math.abs(g) < GAP_MIN) return false;
  return g < 0 ? c.tipo === 'PUT' : c.tipo === 'CALL';
};

/**
 * Todas las razones de un contrato: las del backend + el gap del día cuando aplica a ese contrato (gapAplica).
 * Si el backend es viejo y no manda razones, se arma la regla base con el ratio que sí llega (nunca se inventan datos).
 */
export const razonesDe = (c: ContratoInusual, velas: Vela[]): string[] => detalleRazones(c, velas).map((r) => r.texto);

/** Fuente del gap: la definición (apertura contra el cierre anterior) es estándar; el 2% y la regla de dirección son del equipo. */
export const FUENTE_GAP: Omit<RazonDetalle, 'texto'> = {
  fuente: 'ESTANDAR',
  regla: `Gap = la apertura se separa del cierre anterior (definición estándar del análisis técnico). El umbral de ${GAP_MIN * 100}% y la regla de dirección (gap bajista ↔ puts, gap alcista ↔ calls) son calibración del equipo.`,
};

/**
 * Razones con su FUENTE (lo que se muestra con su ⓘ). Si el backend manda razones_detalle se usan tal cual; si es un
 * backend viejo sin detalle, la regla base (volumen vs open interest) se marca como convención del mercado y las
 * demás como calibración del equipo. Se agrega el gap de hoy cuando aplica a este contrato.
 */
export const detalleRazones = (c: ContratoInusual, velas: Vela[]): RazonDetalle[] => {
  const base: RazonDetalle[] = c.razonesDetalle?.length
    ? c.razonesDetalle
    : (c.razones.length ? c.razones : c.ratio != null ? [`volumen ${c.ratio.toFixed(1)}× el open interest`] : []).map((texto, i) => ({
      texto,
      fuente: i === 0 ? 'ESTANDAR' : 'EQUIPO',
      regla: i === 0 ? 'Convención común de los screeners de actividad inusual: el volumen del día supera al open interest.' : 'Calibración del equipo.',
    }));
  const gap = gapAplica(c, velas) ? razonGap(velas) : null;
  return gap ? [...base, { texto: gap, ...FUENTE_GAP }] : base;
};

/** Texto corto de la fuente para pantalla. */
export const etiquetaFuente = (f: RazonDetalle['fuente']) => (f === 'ESTANDAR' ? 'Estándar' : 'Equipo');

/** Respuesta de GET /opciones/operaciones (lo que usa mezclarOperaciones). */
export interface OperacionesApi {
  sesion: string;
  nota: string;
  accion: { operaciones: number; odd_lots: number; pct_operaciones_odd: number | null; pct_acciones_odd: number | null; bloques: number; mayor: number };
  contratos: Record<string, { razones_detalle: RazonDetalle[] }>;
}

/**
 * Agrega a la actividad lo que dicen las operaciones individuales: las razones de bloques y sweeps a CADA contrato
 * (al final de sus razones, sin repetir) y el resumen de odd lots de la acción. No cambia la actividad original.
 */
export const mezclarOperaciones = (act: ActividadOpciones, op: OperacionesApi): ActividadOpciones => ({
  ...act,
  inusuales: act.inusuales.map((c) => {
    const extra = op.contratos[c.occ]?.razones_detalle ?? [];
    if (!extra.length) return c;
    const base: RazonDetalle[] = c.razonesDetalle?.length ? c.razonesDetalle : c.razones.map((texto, i) => ({ texto, fuente: i === 0 ? 'ESTANDAR' : 'EQUIPO', regla: i === 0 ? 'Convención común de los screeners de actividad inusual: el volumen del día supera al open interest.' : 'Calibración del equipo.' }));
    const nuevos = extra.filter((r) => !base.some((b) => b.texto === r.texto));
    const detalle = [...base, ...nuevos];
    return { ...c, razonesDetalle: detalle, razones: detalle.map((r) => r.texto) };
  }),
  operaciones: {
    sesion: op.sesion, nota: op.nota, operaciones: op.accion.operaciones, oddLots: op.accion.odd_lots,
    pctOperacionesOdd: op.accion.pct_operaciones_odd, pctAccionesOdd: op.accion.pct_acciones_odd, bloques: op.accion.bloques, mayor: op.accion.mayor,
  },
});
