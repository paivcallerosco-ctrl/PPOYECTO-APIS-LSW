// FIC: Une la pantalla con el recomendador del backend (GET /recomendaciones): cada fila de la tabla usa EXACTAMENTE
// el contrato que eligió el recomendador de cada estrategia (strikes y vencimientos) y lo que se guarda es su
// body_para_guardar. La pantalla solo agrega la calificación de los cores sobre ese mismo contrato.
// FIC: Maps each backend recommendation to the exact plan override (same contract) and its save body.
import type { PlanInput, StrategyId } from '../types/screener';

/** Lo que regresa el backend por empresa recomendada (solo los campos que se usan). */
export interface Recomendacion {
  ticker: string;
  motivo?: string;
  variante?: string;
  body_para_guardar?: Record<string, any>;
  [k: string]: any;
}

/** Una fila de la tabla: empresa + estrategia + el contrato del recomendador (o el motivo por el que no hay). */
export interface FilaRecomendada {
  ticker: string;
  estrategia: StrategyId;
  /** Contrato del recomendador como ajuste del plan (null = el recomendador no encontró contrato válido). */
  override: Partial<PlanInput> | null;
  /** Lo que se manda a guardar tal cual lo armó el backend. */
  body: Record<string, any> | null;
  /** Por qué la recomienda o por qué no (texto del backend). */
  motivo: string;
  /** Si el contrato no cabe en el poder de compra de TU cuenta: el aviso del backend (el semáforo baja a amarillo). */
  avisoCapital?: string | null;
}

const fecha = (x: unknown): string | null => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
const num = (x: unknown): number | null => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

/** Traduce el body_para_guardar del backend al ajuste del plan (mismos strikes y vencimientos). null si no se puede. */
export const overrideDeBody = (estrategia: StrategyId, b: Record<string, any> | undefined | null): Partial<PlanInput> | null => {
  if (!b) return null;
  switch (estrategia) {
    case 'wheel': {
      const vence = fecha(b.fecha_vencimiento);
      const k = num(b.strike);
      return vence && k != null ? { vence, strikePrincipal: k } : null;
    }
    case 'pmcc': {
      const vence = fecha(b.fecha_short);
      const venceLargo = fecha(b.fecha_leaps);
      const kCorta = num(b.k_short);
      const kLeaps = num(b.k_leaps);
      return vence && venceLargo && kCorta != null && kLeaps != null ? { vence, venceLargo, strikePrincipal: kCorta, strikeSecundario: kLeaps } : null;
    }
    case 'ratio_backspread': {
      const vence = fecha(b.mercado?.fecha_vencimiento);
      const k1 = num(b.k1);
      const k2 = num(b.k2);
      const v = String(b.variante ?? '').toUpperCase();
      if (!vence || k1 == null || k2 == null || (v !== 'RATIO' && v !== 'BACKSPREAD')) return null;
      // En la pantalla K2 (la pata ×2) es el strike principal y K1 el secundario
      return { vence, strikePrincipal: k2, strikeSecundario: k1, variante: v };
    }
    case 'gamma_scalping': {
      const vence = fecha(b.fecha_vencimiento);
      const k = num(b.strike);
      return vence && k != null ? { vence, strikePrincipal: k } : null;
    }
    default:
      return null;
  }
};

/** Fila con contrato a partir de una empresa recomendada por el backend. */
export const filaDeRecomendacion = (estrategia: StrategyId, e: Recomendacion): FilaRecomendada => {
  const override = overrideDeBody(estrategia, e.body_para_guardar);
  // Si el contrato no cabe en el poder de compra de TU cuenta, se avisa (ya no se esconde la recomendación)
  const aviso = typeof e.aviso_capital === 'string' && e.aviso_capital ? ` ⚠ ${e.aviso_capital}` : '';
  return {
    ticker: String(e.ticker).toUpperCase(),
    estrategia,
    override,
    body: override ? e.body_para_guardar ?? null : null,
    motivo: `${e.motivo ?? ''}${aviso}`.trim(),
    avisoCapital: typeof e.aviso_capital === 'string' && e.aviso_capital ? e.aviso_capital : null,
  };
};

/** Fila SIN contrato (el recomendador la descartó): se muestra con su motivo, nunca con un contrato inventado. */
export const filaDescartada = (estrategia: StrategyId, ticker: string, motivo: string): FilaRecomendada => ({
  ticker: String(ticker).toUpperCase(), estrategia, override: null, body: null, motivo: motivo || 'El recomendador no encontró un contrato válido.',
});

/** Lo que regresa GET /recomendaciones (solo lo que usa la tabla). */
export interface RespuestaRecomendador {
  estrategias_aptas?: { estrategia: StrategyId; detalle: Recomendacion[] }[];
  estrategias_no_aptas?: { estrategia: StrategyId; motivos?: string[] }[];
  pmcc?: ResultadoRecomendador;
  wheel?: ResultadoRecomendador;
  ratio_backspread?: ResultadoRecomendador;
  gamma_scalping?: ResultadoRecomendador;
}
export interface ResultadoRecomendador { empresas?: Recomendacion[]; descartadas?: { ticker: string; motivo?: string; razon?: string }[] }

/** Filas de UNA empresa (modo EMPRESA del backend): una por estrategia, con contrato o con el motivo del descarte. */
export const filasDeEmpresa = (r: RespuestaRecomendador, ticker: string): FilaRecomendada[] => {
  const out: FilaRecomendada[] = [];
  for (const a of r.estrategias_aptas ?? []) {
    const e = a.detalle?.[0];
    if (e) out.push(filaDeRecomendacion(a.estrategia, e));
  }
  for (const n of r.estrategias_no_aptas ?? []) {
    if (!out.some((f) => f.estrategia === n.estrategia)) out.push(filaDescartada(n.estrategia, ticker, (n.motivos ?? []).join(' ')));
  }
  return out;
};

/** Filas del universo del backend (modos LIBRE/ESTRATEGIA) para las estrategias pedidas. */
export const filasDeUniverso = (r: RespuestaRecomendador, ids: StrategyId[]): { filas: FilaRecomendada[]; descartadas: FilaRecomendada[] } => {
  const filas: FilaRecomendada[] = [];
  const descartadas: FilaRecomendada[] = [];
  for (const id of ids) {
    const res = r[id];
    if (!res) continue;
    for (const e of res.empresas ?? []) filas.push(filaDeRecomendacion(id, e));
    for (const d of res.descartadas ?? []) descartadas.push(filaDescartada(id, d.ticker, d.motivo ?? d.razon ?? ''));
  }
  return { filas, descartadas };
};
