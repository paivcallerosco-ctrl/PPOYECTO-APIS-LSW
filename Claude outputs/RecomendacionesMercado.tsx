// FIC: Panel "Recomendaciones" a un lado del mapa del mercado. Pide UNA vez GET /recomendaciones (modo LIBRE: las mejores
// empresas de cada estrategia) y las muestra por estrategia en una lista desplegable (se abre una a la vez).
// Clic en una empresa → abre el Screener con esa empresa y esa estrategia: la fila queda elegida y el panel operativo
// trae el contrato del recomendador (lo hace cambiarTicker de StrategyScreenerPage). No guarda ni manda órdenes.
// SEMÁFORO: es EL MISMO que la pestaña de esa estrategia en el Screener. Para cada empresa de la lista abierta se pide
// su contrato en modo EMPRESA (misma petición y misma caché que usa el Screener), se cargan sus datos reales del mismo
// almacén (useMercado) y se califica con evaluar() de los cores con la misma configuración → semaforo(). Mientras
// se califica se ve un punto gris. Ya no se usa el puntaje del backend para la luz (cada estrategia lo mide distinto
// y el Ratio ni lo trae).
// FILTRO: el backend propone sus 5 mejores por estrategia con SUS reglas (por ejemplo, el Ratio solo compara IV contra
// HV). Si los cores las califican en ROJO no se presentan como recomendación: arriba quedan las que pasan (verde y
// amarillo, ordenadas como en el Screener) y las rojas se juntan en "Descartadas por los cores" con su motivo.
// RENDIMIENTO: solo se califica la estrategia abierta (máx. 5 empresas) y cada calificación se guarda mientras no
// cambien sus datos, su contrato o la configuración (no se recalcula Monte Carlo en cada render).
// FIC: Side panel next to the market map: best companies per strategy (LIBRE mode); click opens the Screener preloaded.
// The traffic light is computed exactly like the Screener tab (same contract, same data, same cores config).
import { useEffect, useRef, useState } from 'react';
import { getRecomendaciones, type EmpresaRecomendada, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { CoreConfig, Evaluacion, StrategyId } from '../types/screener';
import { ESTRATEGIAS } from '../lib/strategies';
import { semaforo } from '../lib/semaforo';
import { analizar } from '../lib/analisis';
import { configInicial, evaluar } from '../lib/cores';
import { filasDeEmpresa, type FilaRecomendada } from '../lib/recomendador';
import { limpiarRecomendaciones, recomendacionDeEmpresa } from '../hooks/useRecomendaciones';
import { pedirCadena, useMercadoVarios } from '../hooks/useMercado';
import Semaforo from './Semaforo';

interface Props {
  /** Abre el Screener con la empresa y la estrategia (contrato del recomendador precargado). */
  onAbrir: (ticker: string, estrategia: StrategyId) => void;
  /** Avisa al mapa qué empresas tienen recomendación, para marcarlas con un punto. */
  onTickers?: (tickers: Set<string>) => void;
  /** Configuración de los cores del Screener (pesos y encendidos) para que la calificación sea la misma. */
  config?: Record<string, CoreConfig>;
}

const MAXIMO = 5; // empresas por estrategia en el panel (el backend ya las manda ordenadas por su puntaje)

const TEXTO_ESTADO: Record<Evaluacion['estado'], string> = { OPERABLE: 'OPERABLE', VIGILAR: 'VIGILAR', NO_RECOMENDADA: 'NO RECOM.', BLOQUEADA: 'BLOQUEADA' };

/** Lo que regresó GET /recomendaciones?ticker=X para una empresa: sus filas (con contrato o descartadas) o el error. */
type EmpresaRec = { filas: FilaRecomendada[] } | { error: string };

interface Calif { ev: Evaluacion | null; s: ReturnType<typeof semaforo>; texto: string; pendiente?: boolean }

// Mismo orden que la tabla del Screener: primero OPERABLE, luego VIGILAR…; a igual estado, mayor compatibilidad
const ORDEN_ESTADO = { OPERABLE: 0, VIGILAR: 1, NO_RECOMENDADA: 2, BLOQUEADA: 3 } as const;

const precioDe = (e: EmpresaRecomendada) => {
  const p = e.precio ?? e.spot;
  return typeof p === 'number' && Number.isFinite(p) ? `$${p.toFixed(2)}` : '';
};

export default function RecomendacionesMercado({ onAbrir, onTickers, config }: Props) {
  const [datos, setDatos] = useState<RespuestaRecomendaciones | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState(0);
  // Estrategia desplegada (una a la vez); null = todas cerradas
  const [abierta, setAbierta] = useState<StrategyId | null>(null);
  // Contrato de cada empresa en modo EMPRESA (el mismo que califica el Screener), por ticker
  const [porEmpresa, setPorEmpresa] = useState<Record<string, EmpresaRec>>({});
  const [configBase] = useState(configInicial);
  const cfg = config ?? configBase;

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

  // Empresas de la estrategia abierta: son las que se califican (máximo 5, para no saturar al backend)
  const listaAbierta = abierta ? (datos?.[abierta]?.empresas ?? []).slice(0, MAXIMO) : [];
  const tickersAbiertos = listaAbierta.map((x) => String(x.ticker).toUpperCase());
  const clave = tickersAbiertos.join(',');

  // Datos reales de esas empresas (mismo almacén y caché que el Screener)
  const mercado = useMercadoVarios(tickersAbiertos, tickersAbiertos.length > 0);

  // Contrato en modo EMPRESA de cada una (misma petición y caché que el Screener)
  useEffect(() => {
    let vivo = true;
    for (const t of tickersAbiertos) {
      if (porEmpresa[t]) continue;
      recomendacionDeEmpresa(t)
        .then((r) => { if (vivo) setPorEmpresa((m) => ({ ...m, [t]: { filas: filasDeEmpresa(r, t) } })); })
        .catch((e: Error) => { if (vivo) setPorEmpresa((m) => ({ ...m, [t]: { error: e.message } })); });
    }
    return () => { vivo = false; };
  }, [clave, version]); // eslint-disable-line react-hooks/exhaustive-deps

  // Calificaciones guardadas: se recalculan solo si cambian los datos, el contrato o la configuración
  const memo = useRef(new Map<string, { st: unknown; rec: unknown; cfg: unknown; c: Calif }>());

  /** Calificación de una empresa en la estrategia abierta, igual que la pestaña del Screener. */
  const calificar = (ticker: string, estrategia: StrategyId): Calif => {
    const t = ticker.toUpperCase();
    const rec = porEmpresa[t];
    const st = mercado[t];
    const k = `${t}|${estrategia}`;
    const g = memo.current.get(k);
    if (g && g.st === st && g.rec === rec && g.cfg === cfg) return g.c;
    const c = calcular(rec, st, estrategia);
    memo.current.set(k, { st, rec, cfg, c });
    return c;
  };
  const calcular = (rec: EmpresaRec | undefined, st: (typeof mercado)[string] | undefined, estrategia: StrategyId): Calif => {
    if (!rec) return { ev: null, s: null, texto: 'calificando…' };
    if ('error' in rec) return { ev: null, s: semaforo(null, { error: rec.error }), texto: 'sin datos' };
    const fila = rec.filas.find((f) => f.estrategia === estrategia) ?? null;
    if (!fila || !fila.override) {
      const motivo = fila?.motivo || 'El recomendador no encontró un contrato válido para esta empresa.';
      return { ev: null, s: semaforo(null, { descartada: motivo }), texto: 'sin contrato' };
    }
    if (!st?.datos) return { ev: null, s: st?.error ? semaforo(null, { error: st.error }) : null, texto: st?.error ? 'sin datos' : 'calificando…' };
    const ev = evaluar(analizar(st.datos), estrategia, cfg, fila.override);
    // Todavía llegan datos (financieros, noticias, calendario o la cadena del vencimiento del contrato): la luz se
    // pone hasta que estén completos, para no mostrar un amarillo de "cores sin datos" que luego cambia.
    if (st.datos.cargandoExtras || ev.plan.faltanCadenas.length) return { ev, s: null, texto: 'calificando…', pendiente: true };
    return { ev, s: semaforo(ev), texto: '' };
  };

  // Calificación de la estrategia abierta (una sola vez por render)
  const califs: Record<string, Calif> = abierta ? Object.fromEntries(tickersAbiertos.map((t) => [t, calificar(t, abierta)])) : {};

  // Cadenas de opciones que falten para el contrato (por ejemplo, un vencimiento semanal), igual que el Screener
  const faltan = tickersAbiertos.flatMap((t) => { const c = califs[t]; return c?.ev ? c.ev.plan.faltanCadenas.map((v) => `${t}|${v}`) : []; });
  useEffect(() => {
    faltan.forEach((k) => { const [t, v] = k.split('|'); pedirCadena(t, v); });
  }, [faltan.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const actualizar = () => {
    limpiarRecomendaciones(); // también el contrato por empresa, para que Mercado y Screener sigan iguales
    setPorEmpresa({});
    memo.current.clear();
    setVersion((v) => v + 1);
  };

  return (
    <aside className="mreco panel" aria-label="Recomendaciones por estrategia">
      <div className="mreco-cab">
        <div>
          <h2>Recomendaciones</h2>
          <p className="muted">Clic en una estrategia para ver sus empresas; clic en una empresa para abrirla en el Screener con el contrato listo.</p>
        </div>
        <button type="button" className="ghost" onClick={actualizar} disabled={cargando}>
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
        // Reparto de la estrategia abierta: las que pasan los cores (ordenadas), las que se califican y las rojas
        const conC = abiertaEsta ? lista.map((x) => ({ x, c: califs[String(x.ticker).toUpperCase()] ?? { ev: null, s: null, texto: 'calificando…' } })) : [];
        const pasan = conC.filter(({ c }) => c.s && c.s.luz !== 'ROJO').sort((p, q) => {
          if (!p.c.ev || !q.c.ev) return p.c.ev ? -1 : q.c.ev ? 1 : 0;
          return ORDEN_ESTADO[p.c.ev.estado] - ORDEN_ESTADO[q.c.ev.estado] || q.c.ev.compatibilidad - p.c.ev.compatibilidad;
        });
        const pendientes = conC.filter(({ c }) => !c.s);
        const rojas = conC.filter(({ c }) => c.s?.luz === 'ROJO');
        const terminado = abiertaEsta && pendientes.length === 0;
        const fila = ({ x, c }: { x: EmpresaRecomendada; c: Calif }, i: number | null) => (
          <button key={x.ticker} type="button" className={`mreco-empresa${c.s?.luz === 'ROJO' ? ' mreco-roja' : ''}`} onClick={() => onAbrir(x.ticker, e.id)}
            title={c.s ? `${c.s.titulo}: ${c.s.motivo}` : x.motivo ?? ''} aria-label={`${x.ticker}, ${e.nombre}: abrir en el Screener con el contrato listo`}
            data-ticker={x.ticker} data-luz={c.s?.luz ?? 'PENDIENTE'}>
            {/* El semáforo va dentro de la celda del lugar para no cambiar las columnas de la fila */}
            <span className="mreco-lugar num">
              {i != null ? `${i + 1} ` : ''}
              {c.s
                ? <Semaforo s={c.s} />
                : <span className="mreco-pend" role="img" aria-label="Calificando con los cores" title="Calificando con los cores…" />}
            </span>
            <span className="mreco-tk">
              <b className="num">{x.ticker}</b>
              <span className="num muted">{precioDe(x)}</span>
            </span>
            <span className="mreco-motivo">{c.s?.luz === 'ROJO' ? `No pasa los cores: ${c.s.motivo}` : x.motivo ?? 'Contrato candidato disponible'}</span>
            {c.ev && !c.pendiente
              ? <span className={`mreco-puntaje num estado ${c.ev.estado}`} title="Estado y compatibilidad con los cores (lo mismo que la pestaña del Screener)">
                  <b>{c.ev.compatibilidad.toFixed(1)}</b>
                  <small>{TEXTO_ESTADO[c.ev.estado]}</small>
                </span>
              : <span className="mreco-puntaje mreco-puntaje-pend muted">{c.texto}</span>}
          </button>
        );
        return (
          <div key={e.id} className={`mreco-est${abiertaEsta ? ' on' : ''}`}>
            <button type="button" className="mreco-btn" aria-expanded={abiertaEsta} aria-controls={idLista}
              onClick={() => setAbierta(abiertaEsta ? null : e.id)}>
              <i style={{ background: e.color }} />
              <span className="mreco-nombre">{e.nombre}</span>
              <span className="mreco-cuenta num" title={terminado ? `${pasan.length} pasan los cores de ${lista.length} que propone el recomendador` : undefined}>
                {datos ? (r?.error ? '!' : terminado && lista.length ? `${pasan.length}/${lista.length}` : lista.length) : ''}
              </span>
              <span className="mreco-flecha" aria-hidden="true">{abiertaEsta ? '▾' : '▸'}</span>
            </button>
            {abiertaEsta && (
              <div id={idLista} className="mreco-lista">
                {r?.error && <p className="mreco-msg down">{r.error}</p>}
                {!r?.error && datos && lista.length === 0 && (
                  <p className="mreco-msg muted">Hoy ninguna empresa cumple las reglas de {e.nombre}.{r?.descartadas?.length ? ` (${r.descartadas.length} descartadas)` : ''}</p>
                )}
                {pasan.map((p, i) => fila(p, i))}
                {pendientes.map((p) => fila(p, null))}
                {terminado && lista.length > 0 && pasan.length === 0 && (
                  <p className="mreco-msg down" role="status">
                    Hoy ninguna de las {lista.length} empresas que propone el recomendador de {e.nombre} pasa los cores. No conviene abrir esta estrategia hoy.
                  </p>
                )}
                {rojas.length > 0 && (
                  <details className="mreco-rojas">
                    <summary>Descartadas por los cores ({rojas.length})</summary>
                    {rojas.map((p) => fila(p, null))}
                  </details>
                )}
              </div>
            )}
          </div>
        );
      })}
      <p className="mreco-pie muted">Arriba solo quedan las que pasan los cores; el semáforo y la calificación son los mismos que en el Screener (mismo contrato, mismos datos y mismos cores).</p>
    </aside>
  );
}
