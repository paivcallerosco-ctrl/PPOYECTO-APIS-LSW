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
// LUZ POR ESTRATEGIA: cada estrategia (abierta o cerrada) lleva su luz en el encabezado: verde si al menos una de sus
// empresas sale en verde, amarillo si las que pasan son solo amarillas, rojo si ninguna pasa (o no hay empresas).
// RENDIMIENTO: se califican las 5 de cada estrategia (sin repetir empresas; primero la abierta), con los contratos
// pedidos de 3 en 3 y los datos por el almacén (también de 3 en 3, con caché de 10 min compartida con el Screener).
// Cada calificación se guarda mientras no cambien sus datos, su contrato o la configuración (no se recalcula Monte
// Carlo en cada render).
// FIC: Side panel next to the market map: best companies per strategy (LIBRE mode); click opens the Screener preloaded.
// The traffic light is computed exactly like the Screener tab (same contract, same data, same cores config).
import { useEffect, useRef, useState } from 'react';
import { getRecomendaciones, type EmpresaRecomendada, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { CoreConfig, Evaluacion, StrategyId } from '../types/screener';
import { ESTRATEGIAS } from '../lib/strategies';
import { semaforo, type Semaforo as SemaforoT } from '../lib/semaforo';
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
  /** Le dice al mapa qué empresas pasan (las mismas que quedan arriba en este panel) y su mejor luz */
  onTickers?: (luces: Map<string, 'VERDE' | 'AMARILLO'>) => void;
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

  // Empresas que se califican: las 5 de cada estrategia, sin repetir, empezando por la estrategia abierta
  const listaDe = (id: StrategyId) => (datos?.[id]?.empresas ?? []).slice(0, MAXIMO);
  const orden = abierta ? [abierta, ...ESTRATEGIAS.map((e) => e.id).filter((id) => id !== abierta)] : ESTRATEGIAS.map((e) => e.id);
  const tickers = [...new Set(orden.flatMap((id) => listaDe(id).map((x) => String(x.ticker).toUpperCase())))];
  const clave = tickers.join(',');

  // Datos reales de esas empresas (mismo almacén y caché que el Screener; se piden de 6 en 6)
  const mercado = useMercadoVarios(tickers, tickers.length > 0);
  // Antigüedad de los datos: si vienen guardados del navegador (lib/guardadoLocal.ts) pueden tener unos minutos
  const masViejo = Math.min(...tickers.map((t) => mercado[t]?.datos?.descargadoEn ?? Infinity));
  const minutosDatos = Number.isFinite(masViejo) ? Math.floor((Date.now() - masViejo) / 60_000) : 0;

  // Contrato en modo EMPRESA de cada una (misma petición y caché que el Screener), de 3 en 3
  useEffect(() => {
    let vivo = true;
    const faltan = tickers.filter((t) => !porEmpresa[t]);
    let k = 0;
    const trabajador = async () => {
      while (vivo && k < faltan.length) {
        const t = faltan[k++];
        try {
          const r = await recomendacionDeEmpresa(t);
          if (vivo) setPorEmpresa((m) => ({ ...m, [t]: { filas: filasDeEmpresa(r, t) } }));
        } catch (e) {
          if (vivo) setPorEmpresa((m) => ({ ...m, [t]: { error: (e as Error).message } }));
        }
      }
    };
    for (let i = 0; i < Math.min(3, faltan.length); i++) void trabajador();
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
    return { ev, s: semaforo(ev, { avisoCapital: fila.avisoCapital }), texto: '' };
  };

  const PEND: Calif = { ev: null, s: null, texto: 'calificando…' };
  // Reparto de cada estrategia (una sola vez por render): las que pasan los cores (ordenadas), las que se califican y las rojas
  const repartos = Object.fromEntries(ESTRATEGIAS.map((e) => {
    const lista = listaDe(e.id);
    const conC = lista.map((x) => ({ x, c: datos ? calificar(String(x.ticker), e.id) : PEND }));
    const pasan = conC.filter(({ c }) => c.s && c.s.luz !== 'ROJO').sort((p, q) => {
      if (!p.c.ev || !q.c.ev) return p.c.ev ? -1 : q.c.ev ? 1 : 0;
      return ORDEN_ESTADO[p.c.ev.estado] - ORDEN_ESTADO[q.c.ev.estado] || q.c.ev.compatibilidad - p.c.ev.compatibilidad;
    });
    const pendientes = conC.filter(({ c }) => !c.s);
    const rojas = conC.filter(({ c }) => c.s?.luz === 'ROJO');
    return [e.id, { lista, conC, pasan, pendientes, rojas, terminado: pendientes.length === 0 }];
  })) as Record<StrategyId, { lista: EmpresaRecomendada[]; conC: { x: EmpresaRecomendada; c: Calif }[]; pasan: { x: EmpresaRecomendada; c: Calif }[]; pendientes: { x: EmpresaRecomendada; c: Calif }[]; rojas: { x: EmpresaRecomendada; c: Calif }[]; terminado: boolean }>;

  // Le dice al mapa qué empresas marcar: SOLO las que pasan las reglas y los cores (las mismas que quedan arriba en
  // este panel), con su mejor luz entre sus estrategias (verde gana a amarillo). Antes se marcaban todas las que
  // proponía el backend, también las rojas y las que ni se calificaban, y el mapa no coincidía con el panel.
  const lucesMapa = new Map<string, 'VERDE' | 'AMARILLO'>();
  for (const e of ESTRATEGIAS) {
    for (const { x, c } of repartos[e.id].pasan) {
      const t = String(x.ticker).toUpperCase();
      const luz = c.s?.luz === 'VERDE' ? 'VERDE' : 'AMARILLO';
      if (luz === 'VERDE' || !lucesMapa.has(t)) lucesMapa.set(t, luz);
    }
  }
  const claveMapa = [...lucesMapa].map(([t, l]) => `${t}:${l}`).sort().join(',');
  useEffect(() => {
    onTickers?.(new Map(lucesMapa));
  }, [claveMapa]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Luz del encabezado de una estrategia (resumen de sus empresas); null mientras se califica. */
  const luzEstrategia = (id: StrategyId, nombre: string): SemaforoT | null => {
    const rp = repartos[id];
    if (!datos || datos[id]?.error) return null;
    if (rp.lista.length === 0) return { luz: 'ROJO', titulo: 'Sin recomendaciones', motivo: `hoy ninguna empresa cumple las reglas del recomendador de ${nombre}` };
    if (!rp.terminado) return null;
    const verdes = rp.pasan.filter((p) => p.c.s?.luz === 'VERDE').length;
    const res = `${rp.pasan.length} de ${rp.lista.length} pasan los cores`;
    if (verdes) return { luz: 'VERDE', titulo: 'Hay contratos para operar', motivo: `${res} (${verdes} en verde)` };
    if (rp.pasan.length) return { luz: 'AMARILLO', titulo: 'Solo con advertencias', motivo: `${res}, todas en amarillo` };
    return { luz: 'ROJO', titulo: 'No conviene hoy', motivo: `ninguna de las ${rp.lista.length} empresas pasa las reglas y los cores` };
  };

  // Cadenas de opciones que falten para los contratos (por ejemplo, un vencimiento semanal), igual que el Screener
  const faltan = ESTRATEGIAS.flatMap((e) => repartos[e.id].conC.flatMap(({ x, c }) => (c.ev ? c.ev.plan.faltanCadenas.map((v) => `${String(x.ticker).toUpperCase()}|${v}`) : [])));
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
          {minutosDatos >= 1 && (
            <p className="muted" style={{ fontSize: 11.5 }} title="Guardados en tu navegador para cargar al instante; se descargan de nuevo solos a los 10 minutos.">
              Datos de las empresas de hace {minutosDatos} min.
            </p>
          )}
        </div>
        <button type="button" className="ghost" onClick={actualizar} disabled={cargando}>
          {cargando ? 'Consultando…' : 'Actualizar'}
        </button>
      </div>

      {error && <p className="mreco-msg down" role="alert">No se pudo consultar el recomendador: {error}</p>}
      {cargando && !datos && <p className="mreco-msg muted" role="status">Buscando las mejores empresas de cada estrategia… (la primera vez puede tardar)</p>}

      {ESTRATEGIAS.map((e) => {
        const r = datos?.[e.id];
        const abiertaEsta = abierta === e.id;
        const idLista = `mreco-${e.id}`;
        const { lista, pasan, pendientes, rojas, terminado } = repartos[e.id];
        const luz = luzEstrategia(e.id, e.nombre);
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
            <span className="mreco-motivo">{c.s?.luz === 'ROJO' ? `No pasa las reglas o los cores: ${c.s.motivo}` : [x.motivo ?? 'Contrato candidato disponible', x.aviso_capital ? `⚠ ${x.aviso_capital}` : ''].filter(Boolean).join(' ')}</span>
            {c.ev && !c.pendiente
              ? <span className={`mreco-puntaje num estado ${c.ev.estado}`} title="Estado y compatibilidad con los cores (lo mismo que la pestaña del Screener)">
                  <b>{c.ev.sinCores ? '—' : c.ev.compatibilidad.toFixed(1)}</b>
                  <small>{TEXTO_ESTADO[c.ev.estado]}</small>
                </span>
              : <span className="mreco-puntaje mreco-puntaje-pend muted">{c.texto}</span>}
          </button>
        );
        return (
          <div key={e.id} className={`mreco-est${abiertaEsta ? ' on' : ''}`}>
            <button type="button" className={`mreco-btn${luz ? ` luz-${luz.luz}` : ''}`} aria-expanded={abiertaEsta} aria-controls={idLista}
              onClick={() => setAbierta(abiertaEsta ? null : e.id)}>
              <i style={{ background: e.color }} />
              <span className="mreco-nombre">{e.nombre}</span>
              <span className="mreco-luz" data-luz={luz?.luz ?? (datos && !r?.error ? 'PENDIENTE' : 'NADA')}>
                {luz ? <Semaforo s={luz} /> : datos && !r?.error ? <span className="mreco-pend" role="img" aria-label="Calificando con los cores" title="Calificando con los cores…" /> : null}
              </span>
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
                {terminado && lista.length > 0 && pasan.length === 0 && !r?.error && (
                  <p className="mreco-msg down" role="status">
                    Hoy ninguna de las {lista.length} empresas que propone el recomendador de {e.nombre} pasa las reglas de seguridad y los cores. No conviene abrir esta estrategia hoy.
                  </p>
                )}
                {rojas.length > 0 && (
                  <details className="mreco-rojas">
                    <summary>Descartadas por las reglas o los cores ({rojas.length})</summary>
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