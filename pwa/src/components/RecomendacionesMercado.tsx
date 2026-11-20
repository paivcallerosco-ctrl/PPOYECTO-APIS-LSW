// FIC: Panel "Recomendaciones" a un lado del mapa del mercado. Pide UNA vez GET /recomendaciones (modo LIBRE: las mejores
// empresas de cada estrategia) y las muestra por estrategia en una lista desplegable (se abre una a la vez).
// Clic en una empresa → abre el Screener con esa empresa y esa estrategia: la fila queda elegida y el panel operativo
// trae el contrato del recomendador (lo hace cambiarTicker de StrategyScreenerPage). No guarda ni manda órdenes.
// FIC: Side panel next to the market map: best companies per strategy (LIBRE mode); click opens the Screener preloaded.
import { useEffect, useState } from 'react';
import { getRecomendaciones, type EmpresaRecomendada, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { StrategyId } from '../types/screener';
import { ESTRATEGIAS } from '../lib/strategies';
import { semaforoPuntaje } from '../lib/semaforo';
import Semaforo from './Semaforo';

interface Props {
  /** Abre el Screener con la empresa y la estrategia (contrato del recomendador precargado). */
  onAbrir: (ticker: string, estrategia: StrategyId) => void;
  /** Avisa al mapa qué empresas tienen recomendación, para marcarlas con un punto. */
  onTickers?: (tickers: Set<string>) => void;
}

const MAXIMO = 5; // empresas por estrategia en el panel (el backend ya las manda ordenadas por su puntaje)

const precioDe = (e: EmpresaRecomendada) => {
  const p = e.precio ?? e.spot;
  return typeof p === 'number' && Number.isFinite(p) ? `$${p.toFixed(2)}` : '';
};
const puntajeDe = (e: EmpresaRecomendada) => (typeof e.puntaje === 'number' && Number.isFinite(e.puntaje) ? e.puntaje.toFixed(1) : null);

export default function RecomendacionesMercado({ onAbrir, onTickers }: Props) {
  const [datos, setDatos] = useState<RespuestaRecomendaciones | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState(0);
  // Estrategia desplegada (una a la vez); null = todas cerradas
  const [abierta, setAbierta] = useState<StrategyId | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setCargando(true);
    setError(null);
    void getRecomendaciones({ refrescar: version > 0 }, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setDatos(d);
        // Abre la primera estrategia que sí tiene empresas
        setAbierta((a) => a ?? ESTRATEGIAS.find((e) => (d[e.id]?.empresas?.length ?? 0) > 0)?.id ?? null);
      })
      .catch((e: Error) => { if (!ctrl.signal.aborted && e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!ctrl.signal.aborted) setCargando(false); });
    return () => ctrl.abort();
  }, [version]);

  // Le dice al mapa qué tickers tienen al menos una recomendación
  useEffect(() => {
    if (!onTickers) return;
    const s = new Set<string>();
    for (const e of ESTRATEGIAS) for (const x of datos?.[e.id]?.empresas ?? []) s.add(x.ticker);
    onTickers(s);
  }, [datos]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside className="mreco panel" aria-label="Recomendaciones por estrategia">
      <div className="mreco-cab">
        <div>
          <h2>Recomendaciones</h2>
          <p className="muted">Clic en una estrategia para ver sus empresas; clic en una empresa para abrirla en el Screener con el contrato listo.</p>
        </div>
        <button type="button" className="ghost" onClick={() => setVersion((v) => v + 1)} disabled={cargando}>
          {cargando ? 'Consultando…' : 'Actualizar'}
        </button>
      </div>

      {error && <p className="mreco-msg down" role="alert">No se pudo consultar el recomendador: {error}</p>}
      {cargando && !datos && <p className="mreco-msg muted" role="status">Buscando las mejores empresas de cada estrategia… (la primera vez puede tardar)</p>}

      {ESTRATEGIAS.map((e) => {
        const r = datos?.[e.id];
        const lista = (r?.empresas ?? []).slice(0, MAXIMO);
        const abiertaEsta = abierta === e.id;
        const idLista = `mreco-${e.id}`;
        return (
          <div key={e.id} className={`mreco-est${abiertaEsta ? ' on' : ''}`}>
            <button type="button" className="mreco-btn" aria-expanded={abiertaEsta} aria-controls={idLista}
              onClick={() => setAbierta(abiertaEsta ? null : e.id)}>
              <i style={{ background: e.color }} />
              <span className="mreco-nombre">{e.nombre}</span>
              <span className="mreco-cuenta num">{datos ? (r?.error ? '!' : lista.length) : ''}</span>
              <span className="mreco-flecha" aria-hidden="true">{abiertaEsta ? '▾' : '▸'}</span>
            </button>
            {abiertaEsta && (
              <div id={idLista} className="mreco-lista">
                {r?.error && <p className="mreco-msg down">{r.error}</p>}
                {!r?.error && datos && lista.length === 0 && (
                  <p className="mreco-msg muted">Hoy ninguna empresa cumple las reglas de {e.nombre}.{r?.descartadas?.length ? ` (${r.descartadas.length} descartadas)` : ''}</p>
                )}
                {lista.map((x, i) => (
                  <button key={x.ticker} type="button" className="mreco-empresa" onClick={() => onAbrir(x.ticker, e.id)}
                    title={x.motivo ?? ''} aria-label={`${x.ticker}, ${e.nombre}: abrir en el Screener con el contrato listo`}>
                    {/* El semáforo va dentro de la celda del lugar para no cambiar las columnas de la fila */}
                    <span className="mreco-lugar num">{i + 1} <Semaforo s={semaforoPuntaje(x.puntaje)} /></span>
                    <span className="mreco-tk">
                      <b className="num">{x.ticker}</b>
                      <span className="num muted">{precioDe(x)}</span>
                    </span>
                    <span className="mreco-motivo">{x.motivo ?? 'Contrato candidato disponible'}</span>
                    {puntajeDe(x) && <span className="mreco-puntaje num" title="Puntaje del recomendador (0 a 100)">{puntajeDe(x)}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <p className="mreco-pie muted">El mapa solo muestra el mercado; los contratos y su calificación con los cores están en el Screener.</p>
    </aside>
  );
}
