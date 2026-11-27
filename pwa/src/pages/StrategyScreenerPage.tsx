// FIC: Página del screener de estrategias de UNA empresa, solo con datos reales. Orden visual: empresa → GRÁFICA →
// CONTRATO (una pestaña por estrategia + panel operativo | desglose de la calificación) → bitácora → cores y noticias.
// Las empresas recomendadas se eligen en el panel "Recomendaciones" del Mercado; al hacer clic se abre aquí con el
// contrato del recomendador ya armado. También se puede escribir cualquier ticker en el buscador de arriba.
// Si los datos de la empresa no llegan, se muestra el motivo y un botón para reintentar (no hay datos de demostración).
// FIC: Single strategy-screener page (3 modes) with real data only.
import { useEffect, useMemo, useState } from 'react';
import { nombreBroker } from '../broker/broker';
import type { CoreConfig, Evaluacion, Modo, PlanInput, StrategyId } from '../types/screener';
import TopBar, { type Vista } from '../components/TopBar';
import PosicionesPage from './PosicionesPage';
import OrdenesPage from './OrdenesPage';
import useMercado, { datosDe, pedir, pedirCadena, useEmpresas, useMercadoVarios } from '../hooks/useMercado';
import QuoteHeader from '../components/QuoteHeader';
import CandleChart, { type Capas, type Resaltado, type Visibles } from '../components/CandleChart';
import IntradayChart from '../components/IntradayChart';
import useIntradia from '../hooks/useIntradia';
import { CONFIG_CORTA, type TemporalidadCorta } from '../lib/intradia';
import Bitacora from '../components/Bitacora';
import CoresPanel, { CORES_CON_OJO, tieneOjo, type CoreConOjo } from '../components/CoresPanel';
import type { FilaTabla } from '../components/StrategyList';
import ScoreBreakdown from '../components/ScoreBreakdown';
import OperationPanel from '../components/OperationPanel';
import EventTables from '../components/EventTables';
import useRecomendaciones, { limpiarRecomendaciones } from '../hooks/useRecomendaciones';
import type { FilaRecomendada } from '../lib/recomendador';
import { analizar } from '../lib/analisis';
import { configInicial, evaluar, lecturas } from '../lib/cores';
import { ESTRATEGIAS, colorEstrategia } from '../lib/strategies';
import MapaPage from './MapaPage';
import Semaforo from '../components/Semaforo';
import TablaProyeccion, { textoEncabezado, type ResultadoProyeccion } from '../components/TablaProyeccion';
import { proyeccionCompleta } from '../lib/proyeccionVelas';
import ComoFunciona from '../components/ComoFunciona';
import ProximosDias from '../components/ProximosDias';
import { semaforo } from '../lib/semaforo';

const ORDEN_ESTADO = { OPERABLE: 0, VIGILAR: 1, NO_RECOMENDADA: 2, BLOQUEADA: 3 } as const;
const TEXTO_ESTADO: Record<Evaluacion['estado'], string> = { OPERABLE: 'OPERABLE', VIGILAR: 'VIGILAR', NO_RECOMENDADA: 'NO RECOM.', BLOQUEADA: 'BLOQUEADA' };
// La página siempre trabaja con UNA empresa: el recomendador regresa sus 4 estrategias (con contrato o con su motivo)
const MODO: Modo = 'EMPRESA';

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
  // Velas de proyección de 2 semanas con soportes/resistencias (solo visual: no es un core)
  { id: 'proyeccion', nombre: 'Proyección', color: 'var(--accent)' },
  // Gaps de precio ≥ 2% (franja entre el cierre anterior y la apertura)
  { id: 'gaps', nombre: 'Gaps', color: 'var(--amber)' },
  { id: 'volumen', nombre: 'Volumen', color: 'var(--dim)' },
  { id: 'etiquetas', nombre: 'Etiquetas', color: 'var(--text)' },
];

// Navegación por hash (#/mapa, #/screener, #/posiciones, #/ordenes): funciona con el botón Atrás y sin servidor (build:html).
// Sin hash se abre el mapa del mercado (pantalla de inicio).
// Enlace directo desde Mercado: #/screener?ticker=TSLA&estrategia=wheel (abre esa empresa con esa estrategia).

const vistaDeHash = (): Vista => {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];

  return h === 'screener' ||
    h === 'posiciones' ||
    h === 'ordenes'
    ? h
    : 'mapa';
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

type Extra = 'operacion' | 'volumen' | 'etiquetas' | 'proyeccion' | 'gaps';

export default function StrategyScreenerPage() {
  const [vista, setVista] = useState<Vista>(vistaDeHash);
  const [inicio] = useState(pedidoDeHash);
  const [ticker, setTicker] = useState(inicio?.ticker ?? 'TSLA');
  // Estrategia pedida desde Mercado: se preselecciona en lugar de "la mejor"
  const [preferida, setPreferida] = useState<StrategyId | null>(inicio?.estrategia ?? null);
  const [config, setConfig] = useState<Record<string, CoreConfig>>(configInicial);
  const [ojos, setOjos] = useState<Record<CoreConOjo, boolean>>(ojosIniciales);
  const [visibles, setVisibles] = useState<Visibles | null>(null); // lo que la gráfica tiene dibujado; la bitácora muestra lo mismo
  const [extra, setExtra] = useState<Record<Extra, boolean>>({ operacion: true, volumen: true, etiquetas: true, proyeccion: true, gaps: true });
  const [rango, setRango] = useState(126);
  // Temporalidad corta (5H, 1D, 1S) = vista intradía; null = vista diaria (3M / 6M). Solo cambia la gráfica.
  const [corta, setCorta] = useState<TemporalidadCorta | null>(null);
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
  const intradia = useIntradia(ticker, vista === 'screener' ? corta : null);
  const a = mercado.datos ? analizar(mercado.datos) : null;
  // Velas de proyección (2 semanas) con su rango probable 80%, calibrados con el backtest de la misma empresa; se mide
  // el tiempo de cálculo. Con IV de Alpaca el rango usa la mezcla IV + HV20 (la IV sola si hay reporte en las 2 semanas)
  // y el skew de la cadena (put 25Δ vs call 25Δ) lo hace asimétrico.
  const proyeccion = useMemo<ResultadoProyeccion | null>(() => {
    if (!a) return null;
    const t0 = performance.now();
    const r = proyeccionCompleta(a.velas, { soportes: a.soportes, resistencias: a.resistencias },
      { ivAnual: a.ivFuente === 'ALPACA' ? a.iv : null, diasAResultados: a.diasAResultados, cadenas: a.cadenas });
    return { ...r, ms: performance.now() - t0 };
  }, [a]);

  // Contratos del recomendador del backend para la empresa abierta (sus 4 estrategias)
  const { empresas } = useEmpresas();
  const rec = useRecomendaciones(MODO, seleccion.estrategia, ticker, empresas.map((e) => e.ticker), recargar, vista === 'screener');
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
  // Una pestaña por estrategia de la empresa abierta: su contrato calificado (o el motivo de por qué no hay)
  const pestanas = ESTRATEGIAS.map((e) => ({
    e,
    tabla: filasTabla.find((f) => f.fila.ticker === ticker && f.fila.estrategia === e.id) ?? null,
    descartada: rec.descartadas.find((d) => d.ticker === ticker && d.estrategia === e.id) ?? null,
  }));

  // Cadenas de opciones que falten para las filas (por ejemplo, un vencimiento semanal que eligió el recomendador)
  const faltanTabla = filasTabla.flatMap((f) => (f.ev ? f.ev.plan.faltanCadenas.map((v) => `${f.fila.ticker}|${v}`) : []));
  useEffect(() => {
    faltanTabla.forEach((k) => { const [t, v] = k.split('|'); pedirCadena(t, v); });
  }, [faltanTabla.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mejor estrategia de la empresa abierta, o la pedida desde Mercado, en cuanto hay calificaciones
  useEffect(() => {
    if (elegirMejor !== ticker || rec.cargando) return;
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
    calendario: ojos.calendario, operacion: extra.operacion, volumen: extra.volumen, etiquetas: extra.etiquetas, proyeccion: extra.proyeccion, gaps: extra.gaps,
  };

  // Clic en la pestaña de una estrategia: se arma su contrato (o se muestra por qué no hay)
  const elegirEstrategia = (estrategia: StrategyId, f: FilaTabla | null) => {
    setSeleccion({ ticker, estrategia, fila: f?.fila ?? null });
    setOverride({});
    if (f) setAnimar((k) => k + 1);
  };

  const cambiarTicker = (t: string, estrategia?: StrategyId | null) => {
    if (vistaDeHash() !== 'screener') window.location.hash = '#/screener';
    setTicker(t);
    setOverride({});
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
      {vista === 'mapa' && <main className="page"><MapaPage onAbrir={cambiarTicker} config={config} /></main>}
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
                ? 'El contrato del recomendador ya está armado abajo, en el panel operativo.'
                : sinContrato
                  ? `El recomendador no encontró contrato: ${sinContrato.motivo}`
                  : 'Preparando el contrato del recomendador…'}
            </span>
            <span className="sp" />
            {ev && seleccion.estrategia === desdeMercado.estrategia && (
              <button type="button" className="linkbtn" onClick={() => document.getElementById('panel-operativo')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ir al contrato ↓</button>
            )}
            <a href="#/mapa" className="linkbtn">← Volver al Mercado</a>
          </div>
        )}
        {a && <QuoteHeader a={a} errorFinanciero={mercado.datos?.financieroError} cargandoExtras={mercado.datos?.cargandoExtras} />}

        {a && <section className="panel" aria-label="Gráfica histórica de velas">
          <div className="chart-bar">
            <b className="num" style={{ color: 'var(--text-strong)' }}>{ticker}</b>
            <span className="muted" style={{ fontSize: 12 }}>{corta ? CONFIG_CORTA[corta].nombre : 'Diario'}</span>
            <span className="tag ok" title={`Precios y opciones de ${nombreBroker()}; noticias de Alpaca`}>Mercado: {nombreBroker()} · Noticias: Alpaca{a.ivFuente === 'ALPACA' ? '' : ' · sin IV hoy'}</span>
            <div className="seg">
              {(['5H', '1D', '1S'] as TemporalidadCorta[]).map((t) => (
                <button key={t} type="button" className={corta === t ? 'on' : ''} title={CONFIG_CORTA[t].nombre} onClick={() => setCorta(t)}>{t}</button>
              ))}
              {[[63, '3M'], [126, '6M']].map(([v, t]) => <button key={t} type="button" className={!corta && rango === v ? 'on' : ''} onClick={() => { setCorta(null); setRango(v as number); }}>{t}</button>)}
            </div>
            {!corta && capas.proyeccion && proyeccion && proyeccion.velas.length > 0 && (
              <span className="tag info" title={`Velas de proyección de 2 semanas; la zona sombreada es donde cayó el cierre real 8 de cada 10 veces en la historia de ${ticker}. Detalle y backtest en la tabla bajo la gráfica. Calculado en ${proyeccion.ms.toFixed(0)} ms.`}>
                {textoEncabezado(proyeccion)}
              </span>
            )}
            <div className="layers" role="group" aria-label="Capas de la gráfica">
              {CHIPS.map((c) => (
                <button key={c.id} type="button" className={`chip ${capas[c.id] ? 'on' : ''}`} style={{ color: capas[c.id] ? undefined : 'var(--dim)' }} aria-pressed={capas[c.id]} onClick={() => toggleCapa(c.id)}>
                  <i style={{ background: c.color }} />{c.nombre}
                </button>
              ))}
            </div>
          </div>
          {corta && (intradia.barras
            ? <IntradayChart ticker={ticker} temp={corta} barras={intradia.barras} />
            : <p className={intradia.error ? 'down' : 'muted'} style={{ margin: 16, fontSize: 12.5 }} role="status">
                {intradia.error ? `No llegaron las velas intradía de ${ticker}: ${intradia.error}` : `Cargando velas intradía de ${ticker}…`}
              </p>)}
          {/* La vista diaria se queda montada (oculta) en 5H / 1D / 1S: la bitácora sigue mostrando lo de las velas diarias */}
          <div hidden={!!corta}><CandleChart a={a} capas={capas} rango={rango} plan={planEnGrafica} colorPlan={colorEstrategia(seleccion.estrategia)} resaltado={resaltado} onResaltar={setResaltado} onVisibles={setVisibles} proyeccion={proyeccion} /></div>
          <div className="legend">
            {/* En 5H / 1D / 1S cada vela es de 5 o 30 min: la media es de 20 VELAS (no días) y no hay media de 50 */}
            {corta
              ? <span><i style={{ background: 'var(--sma20)' }} />Media 20 velas ({CONFIG_CORTA[corta].timeframe === '30Min' ? '30 min' : '5 min'} cada una)</span>
              : <>
                  <span><i style={{ background: 'var(--sma20)' }} />Media 20 días</span>
                  <span><i style={{ background: 'var(--sma50)' }} />Media 50 días</span>
                </>}
            <span><i style={{ borderTop: '2px dashed var(--up)', height: 0 }} />Soporte</span>
            <span><i style={{ borderTop: '2px dashed var(--down)', height: 0 }} />Resistencia</span>
            <span><i style={{ background: 'var(--cyan)' }} />Actividad inusual de opciones (▲ calls · ▼ puts)</span>
            <span><i style={{ background: 'var(--news)' }} />Noticia (R resultados · C calificación · L legal · P producto · D directivos · F fusiones)</span>
            <span><i style={{ background: 'var(--up)', opacity: 0.4, height: 8 }} />Zona de ganancia al vencimiento</span>
            <span><i style={{ borderTop: '2px dotted var(--amber)', height: 0 }} />Breakeven</span>
            <span><i style={{ border: '1px solid var(--up)', borderRightColor: 'var(--down)', borderBottomColor: 'var(--down)', background: 'transparent', height: 8 }} />Vela de proyección S/R (contorno verde si sube, rojo si baja, gris sin cambio; tenue y punteada = escenario de tendencia que no ganó el backtest)</span>
            <span><i style={{ background: 'var(--accent)', height: 2 }} />Camino central de la proyección (el modelo que menos se equivocó en esta empresa)</span>
            <span><i style={{ background: 'var(--accent)', opacity: 0.25, height: 8 }} />Rango probable de la proyección (80% de las veces el cierre real cayó adentro; con skew de opciones puede abrirse más hacia un lado)</span>
            <span><i style={{ background: 'var(--up)', opacity: 0.35, height: 8 }} />Gap ≥ 2% (verde ↑ / rojo ↓; el tooltip dice si ya se rellenó)</span>
            <span>ENTRADA y SALIDA se pueden arrastrar si tapan algo · «Etiquetas» oculta los textos</span>
          </div>
          {!corta && capas.proyeccion && proyeccion && <TablaProyeccion p={proyeccion} />}
        </section>}

        {/* CONTRATO: justo debajo de la gráfica. Una pestaña por estrategia; el panel operativo trae el contrato del
            recomendador ya armado (se puede ajustar y mandar en paper) y a su lado cómo se calificó con los cores. */}
        {a && <section className="panel contrato-zona" id="panel-operativo" aria-label={`Contrato de ${ticker}`}>
          <div className="contrato-h">
            <h2>Contrato de {ticker}</h2>
            <div className="contrato-tabs" role="tablist" aria-label="Estrategia">
              {pestanas.map(({ e, tabla, descartada }) => {
                const activa = seleccion.ticker === ticker && seleccion.estrategia === e.id;
                return (
                  <button key={e.id} type="button" role="tab" aria-selected={activa} className={`contrato-tab ${activa ? 'on' : ''}`}
                    onClick={() => elegirEstrategia(e.id, tabla)} title={descartada && !tabla ? descartada.motivo : undefined}>
                    <Semaforo s={semaforo(tabla?.ev ?? null, { descartada: descartada && !tabla ? descartada.motivo : null, error: tabla?.error, avisoCapital: tabla?.fila.avisoCapital })} />
                    <i style={{ background: e.color }} />
                    <span className="nom">{e.nombre}</span>
                    {tabla?.ev
                      ? <span className={`estado ${tabla.ev.estado}`}>{TEXTO_ESTADO[tabla.ev.estado]} · <span className="num">{tabla.ev.sinCores ? '—' : tabla.ev.compatibilidad.toFixed(1)}</span></span>
                      : tabla
                        ? <span className="muted">{tabla.error ? 'sin datos' : 'calificando…'}</span>
                        : <span className="muted">{rec.cargando ? 'buscando…' : 'sin contrato'}</span>}
                  </button>
                );
              })}
            </div>
            <span className="sp" />
            <ComoFunciona inicial={seleccion.estrategia} />
            <button type="button" className="ghost" disabled={rec.cargando} onClick={() => { limpiarRecomendaciones(); setRecargar((k) => k + 1); setElegirMejor(ticker); }}>
              {rec.cargando ? 'Buscando…' : 'Actualizar'}
            </button>
          </div>
          {rec.error && <p className="down" style={{ margin: '8px 12px 0', fontSize: 12 }}>No se pudo consultar el recomendador: {rec.error}</p>}
          {/* Semáforo de la estrategia elegida con su motivo (en rojo si no cumple) */}
          {seleccion.ticker === ticker && (() => {
            const s = semaforo(ev, { descartada: sinContrato?.motivo ?? null, avisoCapital: seleccion.fila?.avisoCapital });
            return s ? <div className="semaforo-linea" role="status"><Semaforo s={s} detalle /></div> : null;
          })()}
          <div className="contrato-cuerpo">
            {ev
              ? <OperationPanel key={`${seleccion.ticker}-${seleccion.estrategia}-${animar}`} ev={ev} animar={animar > 0} bodyBackend={bodyBackend} venceRecomendado={seleccion.fila?.override?.vence ?? null}
                  editado={Object.keys(override).length > 0} onCambiar={(o) => setOverride((x) => ({ ...x, ...o }))} onRestablecer={() => setOverride({})} />
              : (
                <aside className="panel ops" aria-label="Panel operativo">
                  <div className="panel-h"><h2>Panel operativo</h2></div>
                  <p className="muted" style={{ margin: 12, fontSize: 12.5 }}>
                    {sinContrato
                      ? <>El recomendador no encontró un contrato válido de {sinContrato.ticker} para esta estrategia: {sinContrato.motivo}</>
                      : rec.cargando || seleccion.fila ? 'Armando el contrato del recomendador…' : 'Elige una estrategia arriba para armar su contrato.'}
                  </p>
                </aside>
              )}
            {ev
              ? <ScoreBreakdown ev={ev} config={config} />
              : <section className="panel" aria-label="Desglose de la calificación"><p className="muted" style={{ margin: 12, fontSize: 12.5 }}>Aquí aparece cómo se calificó el contrato con los cores.</p></section>}
          </div>
          {ev && aSel && seleccion.fila?.override && (
            <ProximosDias a={aSel} estrategia={seleccion.estrategia} override={{ ...seleccion.fila.override, ...override }} calendario={aSel.calendario}
              // Precio esperado de cada día = camino central de la proyección de velas (solo si es la misma empresa de la gráfica)
              precios={seleccion.ticker === ticker && proyeccion?.velas.length ? Object.fromEntries(proyeccion.velas.map((v) => [v.fecha, v.c])) : null}
              onUsarStrike={(k) => setOverride((x) => ({ ...x, strikePrincipal: k }))} strikeCentro={seleccion.fila.override.strikePrincipal ?? null} />
          )}
        </section>}

        {a && <Bitacora a={a} visibles={visibles} resaltado={resaltado} onResaltar={setResaltado} />}

        {a && <>
          <h2 className="seccion-t">Análisis de {ticker}</h2>
          <div className="main main-dos">
            <CoresPanel config={config} ojos={ojos} lecturas={lecturas(a)} onCambiar={(id, c) => setConfig((x) => ({ ...x, [id]: c }))}
              onOjo={(id) => setOjos((o) => ({ ...o, [id]: !o[id] }))} onRestablecer={() => { setConfig(configInicial()); setOjos(ojosIniciales()); }} />
            <div className="center">
              <EventTables a={a} noticiasOriginales={mercado.datos?.noticias} errorNoticias={mercado.datos?.noticiasError} resaltado={resaltado} onResaltar={setResaltado} />
            </div>
          </div>
        </>}
        <p className="foot">Precios y opciones de {nombreBroker()} (cuenta paper); noticias vía Alpaca; fundamentales de los reportes anuales a la SEC; juntas FOMC de la Reserva Federal. Información educativa, no es asesoría de inversión. El sistema sugiere; la persona decide y ejecuta.</p>
      </main>}
    </>
  );
}