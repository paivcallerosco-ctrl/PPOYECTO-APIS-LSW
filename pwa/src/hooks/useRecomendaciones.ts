// FIC: Filas de la tabla única de estrategias, con el contrato que eligió el recomendador del backend:
//  - Por empresa:    GET /recomendaciones?ticker=X → las 4 estrategias de esa empresa (con contrato o con su motivo).
//  - Por estrategia: GET /recomendaciones?estrategia=S → las mejores del universo del backend + las empresas de la base
//                    que no estén en esa lista (cada una con GET /recomendaciones?ticker=…, de 3 en 3).
//  - Libre:          GET /recomendaciones → las 4 estrategias del universo + las empresas de la base.
// Caché de 10 minutos. El backend también guarda sus cálculos, así que la segunda vez es casi instantánea.
// FIC: Rows for the single strategy table, always with the backend recommender's contract.
import { useEffect, useState } from 'react';
import type { Modo, StrategyId } from '../types/screener';
import { filaDescartada, filasDeEmpresa, filasDeUniverso, type FilaRecomendada } from '../lib/recomendador';
import { getRecomendaciones, type RespuestaRecomendaciones } from '../services/screenerApi';

const IDS: StrategyId[] = ['pmcc', 'wheel', 'ratio_backspread', 'gamma_scalping'];
const TTL_MS = 10 * 60 * 1000;
const MAX_A_LA_VEZ = 3;

export interface EstadoRecomendaciones {
  filas: FilaRecomendada[];
  /** Empresas que el recomendador revisó y descartó (con su motivo), por estrategia. */
  descartadas: FilaRecomendada[];
  cargando: boolean;
  /** "Analizando 4 de 10 empresas…" mientras se revisan las empresas de la base. */
  progreso: string | null;
  error: string | null;
  /** Aviso del backend cuando valuó contratos sin cotización con precio teórico (mercado cerrado, plan sin datos). */
  teoricos: string | null;
}

const vacio: EstadoRecomendaciones = { filas: [], descartadas: [], cargando: true, progreso: null, error: null, teoricos: null };

// ---------- caché ----------
const cache = new Map<string, { hasta: number; promesa: Promise<RespuestaRecomendaciones> }>();
const pedirRec = (params: { estrategia?: StrategyId; ticker?: string }) => {
  const clave = JSON.stringify(params);
  const c = cache.get(clave);
  if (c && c.hasta > Date.now()) return c.promesa;
  const promesa = getRecomendaciones(params);
  cache.set(clave, { hasta: Date.now() + TTL_MS, promesa });
  promesa.catch(() => cache.delete(clave)); // un error no se queda guardado
  return promesa;
};

/** Corre fn sobre cada elemento, máximo n a la vez. */
const enLotes = async <T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); }
  }));
  return out;
};

export default function useRecomendaciones(modo: Modo, estrategia: StrategyId, ticker: string, empresasBase: string[], recargar: number, activo = true): EstadoRecomendaciones {
  const [estado, setEstado] = useState<EstadoRecomendaciones>(vacio);
  const base = empresasBase.join(',');

  useEffect(() => {
    if (!activo) { setEstado(vacio); return; }
    let vivo = true;
    const poner = (e: Partial<EstadoRecomendaciones>) => { if (vivo) setEstado((s) => ({ ...s, ...e })); };
    setEstado(vacio);
    (async () => {
      try {
        if (modo === 'EMPRESA') {
          const r = await pedirRec({ ticker });
          const filas = filasDeEmpresa(r, ticker);
          poner({ filas: filas.filter((f) => f.override), descartadas: filas.filter((f) => !f.override), cargando: false, teoricos: [r.fuente_datos?.respaldo_alpaca, r.fuente_datos?.precios_teoricos].filter(Boolean).join(' ') || null });
          return;
        }
        const ids = modo === 'ESTRATEGIA' ? [estrategia] : IDS;
        const r = await pedirRec(modo === 'ESTRATEGIA' ? { estrategia } : {});
        const universo = filasDeUniverso(r, ids);
        poner({ filas: universo.filas, descartadas: universo.descartadas, teoricos: [r.fuente_datos?.respaldo_alpaca, r.fuente_datos?.precios_teoricos].filter(Boolean).join(' ') || null });
        // Empresas de la base que el backend no revisó en su universo: se piden una por una (modo EMPRESA)
        const vistas = new Set([...universo.filas, ...universo.descartadas].map((f) => `${f.estrategia}|${f.ticker}`));
        const faltan = empresasBase.filter((t) => ids.some((id) => !vistas.has(`${id}|${t}`)));
        let hechas = 0;
        if (faltan.length) poner({ progreso: `Analizando ${hechas} de ${faltan.length} empresas de la base…` });
        await enLotes(faltan, MAX_A_LA_VEZ, async (t) => {
          try {
            const rr = await pedirRec({ ticker: t });
            const filas = filasDeEmpresa(rr, t).filter((f) => ids.includes(f.estrategia) && !vistas.has(`${f.estrategia}|${f.ticker}`));
            poner({});
            if (vivo) {
              setEstado((s) => ({
                ...s,
                filas: [...s.filas, ...filas.filter((f) => f.override)],
                descartadas: [...s.descartadas, ...filas.filter((f) => !f.override)],
              }));
            }
          } catch (e) {
            if (vivo) setEstado((s) => ({ ...s, descartadas: [...s.descartadas, ...ids.map((id) => filaDescartada(id, t, `No se pudo consultar: ${(e as Error).message}`))] }));
          } finally {
            hechas++;
            poner({ progreso: hechas < faltan.length ? `Analizando ${hechas} de ${faltan.length} empresas de la base…` : null });
          }
        });
        poner({ cargando: false, progreso: null });
      } catch (e) {
        poner({ cargando: false, progreso: null, error: (e as Error).message });
      }
    })();
    return () => { vivo = false; };
  }, [modo, estrategia, ticker, base, recargar, activo]); // eslint-disable-line react-hooks/exhaustive-deps

  return estado;
}

/** Contrato del recomendador para UNA empresa (modo EMPRESA) con la misma caché que el Screener (lo usa Mercado). */
export const recomendacionDeEmpresa = (ticker: string) => pedirRec({ ticker });

/** Vacía la caché (botón "Actualizar"). */
export const limpiarRecomendaciones = () => cache.clear();
