// FIC: Página única del screener de estrategias (3 modos), solo con datos reales. Orden visual: empresa → GRÁFICA →
// tabla de recomendaciones (a todo lo ancho) → bitácora → cores | desglose | panel operativo → actividad y noticias.
// Si los datos de la empresa no llegan, se muestra el motivo y un botón para reintentar (no hay datos de demostración).
// FIC: Single strategy-screener page (3 modes) with real data only.
import { useEffect, useState } from 'react';
import { nombreBroker } from '../broker/broker';
import type { CoreConfig, Modo, PlanInput, StrategyId } from '../types/screener';
import TopBar, { type Vista } from '../components/TopBar';
import PosicionesPage from './PosicionesPage';
import OrdenesPage from './OrdenesPage';
import useMercado, { datosDe, pedir, pedirCadena, useEmpresas, useMercadoVarios } from '../hooks/useMercado';
import QuoteHeader from '../components/QuoteHeader';
import CandleChart, { type Capas, type Resaltado, type Visibles } from '../components/CandleChart';
import Bitacora from '../components/Bitacora';
import CoresPanel, { CORES_CON_OJO, tieneOjo, type CoreConOjo } from '../components/CoresPanel';
import StrategyList, { type FilaTabla, type Grupo } from '../components/StrategyList';
import ScoreBreakdown from '../components/ScoreBreakdown';
import OperationPanel from '../components/OperationPanel';
import EventTables from '../components/EventTables';
import useRecomendaciones, { limpiarRecomendaciones } from '../hooks/useRecomendaciones';
import type { FilaRecomendada } from '../lib/recomendador';
import { analizar } from '../lib/analisis';
import { configInicial, evaluar, lecturas } from '../lib/cores';
import { ESTRATEGIAS, colorEstrategia } from '../lib/strategies';
import MapaPage from './MapaPage';

const ORDEN_ESTADO = { OPERABLE: 0, VIGILAR: 1, NO_RECOMENDADA: 2, BLOQUEADA: 3 } as const;

// Capas de la gráfica que pertenecen a un core: las controla su ojito, no su checkbox (el checkbox es solo de la calificación)
// Al cargar, cada ojito arranca igual que el checkbox de su core, para que la gráfica se vea como siempre.
const ojosIniciales = (): Record<CoreConOjo, boolean> => {
  const c = configInicial();
  return Object.fromEntries(CORES_CON_OJO.map((id) => [id, c[id].activo])) as Record<CoreConOjo, boolean>;
};
const CHIPS: { id: keyof Capas; nombre: string; color: string }[] = [
  { id: 'tendencia', nombre: 'Medias y cruces', color: 'var(--sma20)' },
  { id: 'indicadores', nombre: 'Indicadores (RSI, MACD)', color: 'var(--accent)' },
  { id: 'sr', nombre: 'Soportes / resistencias', color: 'var(--up)' },
  { id: 'actividad', nombre: 'Actividad de opciones', color: 'var(--cyan)' },
  { id: 'noticias', nombre: 'Noticias', color: 'var(--news)' },
  { id: 'calendario', nombre: 'Calendario', color: 'var(--muted)' },
  { id: 'operacion', nombre: 'Operación', color: 'var(--accent)' },
  { id: 'volumen', nombre: 'Volumen', color: 'var(--dim)' },
  { id: 'etiquetas', nombre: 'Etiquetas', color: 'var(--text)' },
];

// Navegación por hash (#/mapa, #/screener, #/posiciones, #/ordenes): funciona con el botón Atrás y sin servidor (build:html).
// Sin hash se abre el mapa del mercado (pantalla de inicio).
// Enlace directo desde Mercado: #/screener?ticker=TSLA&estrategia=wheel (abre esa empresa con esa estrategia).
const vistaDeHash = (): Vista => {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return h === 'screener' || h === 'posiciones' || h === 'ordenes' ? h : 'mapa';
};
const pedidoDeHash = (): { ticker: string; estrategia: StrategyId | null } | null => {
  const [ruta, qs = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(qs);
  const t = (p.get('ticker') ?? '').trim().toUpperCase();
  if (ruta !== 'screener' || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) return null;
  const e = p.get('estrategia');
  return { ticker: t, estrategia: ESTRATEGIAS.some((x) => x.id === e) ? (e as StrategyId) : null };
};
const limpiarHash = () => { try { window.history.replaceState(null, '', '#/screener'); } catch { /* sin history */ } };

type Extra = 'operacion' | 'volumen' | 'etiquetas';

export default function StrategyScreenerPage() {
  const [vista, setVista] = useState<Vista>(vistaDeHash);
  const [inicio] = useState(pedidoDeHash);
  const [ticker, setTicker] = useState(inicio?.ticker ?? 'TSLA');
  // Estrategia pedida desde Mercado: se preselecciona en lugar de "la mejor"
  const [preferida, setPreferida] = useState<StrategyId | null>(inicio?.estrategia ?? null);
  const [modo, setModo] = useState<Modo>('EMPRESA');
  const [filtro, setFiltro] = useState<StrategyId>('pmcc');
  const [config, setConfig] = useState<Record<string, CoreConfig>>(configInicial);
  const [ojos, setOjos] = useState<Record<CoreConOjo, boolean>>(ojosIniciales);
  const [visibles, setVisibles] = useState<Visibles | null>(null); // lo que la gráfica tiene dibujado; la bitácora muestra lo mismo
  const [extra, setExtra] = useState<Record<Extra, boolean>>({ operacion: true, volumen: true, etiquetas: true });
  const [rango, setRango] = useState(126);
  // Cambios que la persona hace en el panel sobre el contrato del recomendador
  const [override, setOverride] = useState<Partial<PlanInput>>({});
  const [resaltado, setResaltado] = useState<Resaltado | null>(null);
  const [animar, setAnimar] = useState(0);
  const [recargar, setRecargar] = useState(0);
  // Fila elegida: empresa + estrategia + el contrato del recomendador (null = el recomendador no encontró contrato)
  const [seleccion, setSeleccion] = useState<{ ticker: string; estrategia: StrategyId; fila: FilaRecomendada | null }>({ ticker: inicio?.ticker ?? 'TSLA', estrategia: inicio?.estrategia ?? 'pmcc', fila: null });
  // Al abrir una empresa se elige su mejor estrategia (o la pedida) en cuanto la tabla tiene sus calificaciones
  const [elegirMejor, setElegirMejor] = useState<string | null>(inicio?.ticker ?? 'TSLA');
  // Aviso "Viniste del Mercado": empresa + estrategia que se pidieron desde el panel de Recomendaciones del mapa
  const [desdeMercado, setDesdeMercado] = useState<{ ticker: string; estrategia: StrategyId } | null>(
    inicio?.estrategia ? { ticker: inicio.ticker, estrategia: inicio.estrategia } : null);

  const mercado = useMercado(ticker, vista === 'screener');
  const a = mercado.datos ? analizar(mercado.datos) : null;

  // La tabla única: filas del recomendador del backend (universo del backend + empresas de la base)
  const { empresas } = useEmpresas();
  const rec = useRecomendaciones(modo, filtro, ticker, empresas.map((e) => e.ticker), recargar, vista === 'screener');
  const tickersFilas = [...new Set(rec.filas.map((f) => f.ticker))];
  const varios = useMercadoVarios(tickersFilas, vista === 'screener');

  // Cada fila se califica con los cores sobre EL MISMO contrato del recomendador
  const filasTabla: FilaTabla[] = rec.filas.map((fila) => {
    const st = varios[fila.ticker];
    if (!st?.datos || !fila.override) return { fila, ev: null, error: st?.error ?? null };
    return { fila, ev: evaluar(analizar(st.datos), fila.estrategia, config, fila.override) };
  });
  const ordenarFilas = (xs: FilaTabla[]) => [...xs].sort((x, y) => {
    if (!x.ev || !y.ev) return x.ev ? -1 : y.ev ? 1 : 0;
    return ORDEN_ESTADO[x.ev.estado] - ORDEN_ESTADO[y.ev.estado] || y.ev.compatibilidad - x.ev.compatibilidad;
  });
  const grupos: Grupo[] = modo === 'LIBRE'
    ? ESTRATEGIAS.map((e) => ({ titulo: e.nombre, color: e.color, filas: ordenarFilas(filasTabla.filter((f) => f.fila.estrategia === e.id)) }))
    : [{ titulo: null, filas: ordenarFilas(filasTabla) }];
  const pendientes = filasTabla.filter((f) => !f.ev && !f.error).length;
  const avisoLista = [rec.error ? `No se pudo consultar el recomendador: ${rec.error}` : null, rec.progreso,
    pendientes ? `Calificando ${pendientes} fila${pendientes > 1 ? 's' : ''} con los datos de cada empresa…` : null,
    rec.teoricos].filter(Boolean).join(' · ') || null;

  // Cadenas de opciones que falten para las filas (por ejemplo, un vencimiento semanal que eligió el recomendador)
  const faltanTabla = filasTabla.flatMap((f) => (f.ev ? f.ev.plan.faltanCadenas.map((v) => `${f.fila.ticker}|${v}`) : []));
  useEffect(() => {
    faltanTabla.forEach((k) => { const [t, v] = k.split('|'); pedirCadena(t, v); });
  }, [faltanTabla.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mejor estrategia de la empresa abierta (Por empresa), o la pedida desde Mercado, en cuanto hay calificaciones
  useEffect(() => {
    if (elegirMejor !== ticker || modo !== 'EMPRESA' || rec.cargando) return;
    const delTicker = filasTabla.filter((f) => f.fila.ticker === ticker && (!preferida || f.fila.estrategia === preferida));
    if (delTicker.some((f) => !f.ev && !f.error)) return; // todavía se están calificando
    const listas = ordenarFilas(delTicker.filter((f) => f.ev));
    if (listas.length) setSeleccion({ ticker, estrategia: listas[0].fila.estrategia, fila: listas[0].fila });
    else setSeleccion({ ticker, estrategia: preferida ?? seleccion.estrategia, fila: null });
    setElegirMejor(null);
    setPreferida(null);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const datosSel = seleccion.ticker === ticker ? mercado.datos : datosDe(seleccion.ticker);
  const aSel = datosSel ? analizar(datosSel) : null;
  const ev = aSel && seleccion.fila?.override ? evaluar(aSel, seleccion.estrategia, config, { ...seleccion.fila.override, ...override }) : null;
  // Lo que se guarda: el body del recomendador tal cual si no se cambió nada en el panel; si se cambió, el que arma la pantalla
  const bodyBackend = seleccion.fila?.body && Object.keys(override).length === 0 ? seleccion.fila.body : null;

  // Si el plan necesita la cadena de un vencimiento que no se ha pedido (por ejemplo, otra fecha en el panel), se pide
  const faltan = ev?.plan.faltanCadenas.join(',') ?? '';
  useEffect(() => {
    if (ev) ev.plan.faltanCadenas.forEach((v) => pedirCadena(ev.ticker, v));
  }, [faltan]); // eslint-disable-line react-hooks/exhaustive-deps

  const capas: Capas = {
    sr: ojos.sr, tendencia: ojos.tendencia, indicadores: ojos.indicadores, noticias: ojos.noticias, actividad: ojos.actividad,
    calendario: ojos.calendario, operacion: extra.operacion, volumen: extra.volumen, etiquetas: extra.etiquetas,
  };

  const elegir = (f: FilaTabla) => {
    setDesdeMercado(null);
    setTicker(f.fila.ticker);
    setSeleccion({ ticker: f.fila.ticker, estrategia: f.fila.estrategia, fila: f.fila });
    setOverride({});
    setAnimar((k) => k + 1);
  };

  const cambiarTicker = (t: string, estrategia?: StrategyId | null) => {
    if (vistaDeHash() !== 'screener') window.location.hash = '#/screener';
    setTicker(t);
    setOverride({});
    setModo('EMPRESA');
    setPreferida(estrategia ?? null);
    setDesdeMercado(estrategia ? { ticker: t, estrategia } : null);
    setSeleccion((s) => ({ ticker: t, estrategia: estrategia ?? s.estrategia, fila: null }));
    setElegirMejor(t);
  };

  // Navegación por hash; si llega un enlace directo (#/screener?ticker=…&estrategia=…) se abre esa empresa
  useEffect(() => {
    if (inicio) limpiarHash();
    const cambiar = () => {
      const pedido = pedidoDeHash();
      if (pedido) { limpiarHash(); cambiarTicker(pedido.ticker, pedido.estrategia); }
      setVista(vistaDeHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', cambiar);
    return () => window.removeEventListener('hashchange', cambiar);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarModo = (m: Modo) => {
    setModo(m);
    if (m === 'EMPRESA') setElegirMejor(ticker);
  };

  const toggleCapa = (id: keyof Capas) => {
    if (tieneOjo(id)) setOjos((o) => ({ ...o, [id]: !o[id] }));
    else setExtra((x) => ({ ...x, [id]: !x[id as Extra] }));
  };

  const planEnGrafica = ev && seleccion.ticker === ticker ? ev.plan : null;
  const sinContrato = seleccion.ticker === ticker && !seleccion.fila && !rec.cargando
    ? rec.descartadas.find((d) => d.ticker === ticker && d.estrategia === seleccion.estrategia) ?? rec.descartadas.find((d) => d.ticker === ticker) ?? null
    : null;

  return (
    <>
      <TopBar vista={vista} onTicker={cambiarTicker} />
      {vista === 'mapa' && <main className="page"><MapaPage onAbrir={cambiarTicker} /></main>}
      {vista === 'posiciones' && <main className="page"><PosicionesPage /></main>}
      {vista === 'ordenes' && <main className="page"><OrdenesPage /></main>}
      {vista === 'screener' && <main className="page">
        {!a && (
          <section className="panel" aria-live="polite" style={{ padding: 16 }}>
            {mercado.error
              ? <>
                  <b className="down">No se pudieron cargar los datos de {ticker}.</b>
                  <p className="muted" style={{ margin: '6px 0 10px', fontSize: 12 }}>{mercado.error}</p>
                  <button type="button" className="ghost" onClick={() => pedir(ticker, true, true)}>Reintentar</button>
                </>
              : <>
                  <b>Cargando datos de {ticker}…</b>
                  <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>Precios, noticias, opciones, calendario y reportes financieros.</p>
                </>}
          </section>
        )}
        {!a && !rec.cargando && (rec.filas.length > 0 || rec.descartadas.length > 0 || rec.error) && (
          <section className="panel" style={{ padding: 12 }} aria-label="Recomendaciones sin gráfica">
            <b>Recomendador de {nombreBroker()}</b>
            <p className="muted" style={{ margin: '6px 0', fontSize: 12 }}>La gráfica no pudo cargarse, pero estas respuestas del recomendador sí están disponibles. También puedes ver ambos brokers desde Mercado.</p>
            {rec.error ? <p className="down">{rec.error}</p> : null}
            {[...rec.filas, ...rec.descartadas].filter((x) => x.ticker === ticker).map((x) => (
              <p key={`${x.ticker}-${x.estrategia}`} style={{ fontSize: 12, margin: '6px 0' }}>
                <b>{x.estrategia}</b>: {x.override ? 'Apta según el backend' : `No apta: ${x.motivo}`}
              </p>
            ))}
          </section>
        )}
        {desdeMercado && desdeMercado.ticker === ticker && (
          <div className="desde-mercado" role="status">
            <i style={{ background: colorEstrategia(desdeMercado.estrategia) }} />
            <span>
              Viniste del Mercado: <b>{desdeMercado.ticker} · {ESTRATEGIAS.find((e) => e.id === desdeMercado.estrategia)?.nombre}</b>.{' '}
              {seleccion.ticker === ticker && seleccion.estrategia === desdeMercado.estrategia && ev
                ? 'La fila ya está elegida y el contrato del recomendador quedó en el panel operativo.'
                : sinContrato
                  ? `El recomendador no encontró contrato: ${sinContrato.motivo}`
                  : 'Preparando el contrato del recomendador…'}
            </span>
            <span className="sp" />
            {ev && seleccion.estrategia === desdeMercado.estrategia && (
              <button type="button" className="linkbtn" onClick={() => document.getElementById('panel-operativo')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ir al panel operativo ↓</button>
            )}
            <a href="#/mapa" className="linkbtn">← Volver al Mercado</a>
          </div>
        )}
        {a && <QuoteHeader a={a} errorFinanciero={mercado.datos?.financieroError} cargandoExtras={mercado.datos?.cargandoExtras} />}

        {a && <section className="panel" aria-label="Gráfica histórica de velas">
          <div className="chart-bar">
            <b className="num" style={{ color: 'var(--text-strong)' }}>{ticker}</b>
            <span className="muted" style={{ fontSize: 12 }}>Diario</span>
            <span className="tag ok" title={`Precios y opciones de ${nombreBroker()}; noticias de Alpaca`}>Mercado: {nombreBroker()} · Noticias: Alpaca{a.ivFuente === 'ALPACA' ? '' : ' · sin IV hoy'}</span>
            <div className="seg">
              {[[63, '3M'], [126, '6M']].map(([v, t]) => <button key={t} type="button" className={rango === v ? 'on' : ''} onClick={() => setRango(v as number)}>{t}</button>)}
            </div>
            <div className="layers" role="group" aria-label="Capas de la gráfica">
              {CHIPS.map((c) => (
                <button key={c.id} type="button" className={`chip ${capas[c.id] ? 'on' : ''}`} style={{ color: capas[c.id] ? undefined : 'var(--dim)' }} aria-pressed={capas[c.id]} onClick={() => toggleCapa(c.id)}>
                  <i style={{ background: c.color }} />{c.nombre}
                </button>
              ))}
            </div>
          </div>
          <CandleChart a={a} capas={capas} rango={rango} plan={planEnGrafica} colorPlan={colorEstrategia(seleccion.estrategia)} resaltado={resaltado} onResaltar={setResaltado} onVisibles={setVisibles} />
          <div className="legend">
            <span><i style={{ background: 'var(--sma20)' }} />Media 20 días</span>
            <span><i style={{ background: 'var(--sma50)' }} />Media 50 días</span>
            <span><i style={{ borderTop: '2px dashed var(--up)', height: 0 }} />Soporte</span>
            <span><i style={{ borderTop: '2px dashed var(--down)', height: 0 }} />Resistencia</span>
            <span><i style={{ background: 'var(--cyan)' }} />Actividad inusual de opciones (▲ calls · ▼ puts)</span>
            <span><i style={{ background: 'var(--news)' }} />Noticia (R resultados · C calificación · L legal · P producto · D directivos · F fusiones)</span>
            <span><i style={{ background: 'var(--up)', opacity: 0.4, height: 8 }} />Zona de ganancia al vencimiento</span>
            <span><i style={{ borderTop: '2px dotted var(--amber)', height: 0 }} />Breakeven</span>
            <span>ENTRADA y SALIDA se pueden arrastrar si tapan algo · «Etiquetas» oculta los textos</span>
          </div>
        </section>}

        {/* Recomendaciones: justo debajo de la gráfica y a todo lo ancho, para que se vean sin bajar hasta el análisis */}
        {a && <div className="reco-destacada" id="recomendaciones">
          <StrategyList modo={modo} onModo={cambiarModo} estrategia={filtro} onEstrategia={setFiltro} ticker={ticker} grupos={grupos} descartadas={rec.descartadas}
            seleccion={seleccion} onElegir={elegir} aviso={avisoLista} cargando={rec.cargando} onActualizar={() => { limpiarRecomendaciones(); setRecargar((k) => k + 1); }} />
        </div>}

        {a && <Bitacora a={a} visibles={visibles} resaltado={resaltado} onResaltar={setResaltado} />}

        {a && <>
          <h2 className="seccion-t" id="panel-operativo">Análisis de {ticker}</h2>
          <div className="main">
            <CoresPanel config={config} ojos={ojos} lecturas={lecturas(a)} onCambiar={(id, c) => setConfig((x) => ({ ...x, [id]: c }))}
              onOjo={(id) => setOjos((o) => ({ ...o, [id]: !o[id] }))} onRestablecer={() => { setConfig(configInicial()); setOjos(ojosIniciales()); }} />
            <div className="center">
              {ev
                ? <ScoreBreakdown ev={ev} config={config} />
                : <section className="panel" aria-label="Desglose de la calificación"><p className="muted" style={{ margin: 12, fontSize: 12.5 }}>Elige una fila de las recomendaciones para ver cómo se calificó.</p></section>}
            </div>
            {ev
              ? <OperationPanel key={`${seleccion.ticker}-${seleccion.estrategia}-${animar}`} ev={ev} animar={animar > 0} bodyBackend={bodyBackend}
                  editado={Object.keys(override).length > 0} onCambiar={(o) => setOverride((x) => ({ ...x, ...o }))} onRestablecer={() => setOverride({})} />
              : (
                <aside className="panel ops" aria-label="Panel operativo">
                  <div className="panel-h"><h2>Panel operativo</h2></div>
                  <p className="muted" style={{ margin: 12, fontSize: 12.5 }}>
                    {sinContrato
                      ? <>El recomendador no encontró un contrato válido de {sinContrato.ticker}: {sinContrato.motivo}</>
                      : rec.cargando || seleccion.fila ? 'Preparando el contrato del recomendador…' : 'Elige una fila de la tabla para precargar la operación.'}
                  </p>
                </aside>
              )}
          </div>
          <EventTables a={a} noticiasOriginales={mercado.datos?.noticias} errorNoticias={mercado.datos?.noticiasError} resaltado={resaltado} onResaltar={setResaltado} />
        </>}
        <p className="foot">Precios y opciones de {nombreBroker()} (cuenta paper); noticias vía Alpaca; fundamentales de los reportes anuales a la SEC; juntas FOMC de la Reserva Federal. Información educativa, no es asesoría de inversión. El sistema sugiere; la persona decide y ejecuta.</p>
      </main>}
    </>
  );
}
