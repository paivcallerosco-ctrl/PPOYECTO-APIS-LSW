//Página única del screener de estrategias (3 modos). Orden visual: empresa → GRÁFICA ARRIBA → cores |
// recomendadas + desglose | panel operativo → noticias e institucionales.
//  Single strategy-screener page (3 modes) with the chart on top.
import { Usuarios } from '../components/Usuarios';
import { useEffect, useMemo, useState } from 'react';
import type { CoreConfig, Evaluacion, Modo, PlanInput, StrategyId } from '../types/screener';
import TopBar, { type Vista } from '../components/TopBar';
import PosicionesPage from './PosicionesPage';
import OrdenesPage from './OrdenesPage';
import useMercado from '../hooks/useMercado';
import QuoteHeader from '../components/QuoteHeader';
import CandleChart, { type Capas, type Resaltado } from '../components/CandleChart';
import CoresPanel from '../components/CoresPanel';
import StrategyList, { type Grupo } from '../components/StrategyList';
import ScoreBreakdown from '../components/ScoreBreakdown';
import OperationPanel from '../components/OperationPanel';
import EventTables from '../components/EventTables';
import ApiRecomendaciones from '../components/ApiRecomendaciones';
import { USAR_API } from '../services/screenerApi';
import { analizar, PERFILES } from '../lib/mockData';
import { configInicial, evaluar, lecturas } from '../lib/cores';
import { ESTRATEGIAS, colorEstrategia } from '../lib/strategies';

const ORDEN_ESTADO = { OPERABLE: 0, VIGILAR: 1, NO_RECOMENDADA: 2, BLOQUEADA: 3 } as const;
const ordenar = (xs: Evaluacion[]) => [...xs].sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] || b.compatibilidad - a.compatibilidad);

// Capas de la gráfica que dependen de un core (si el core se apaga, la capa se oculta)
const CAPA_CORE: Partial<Record<keyof Capas, string>> = { sr: 'sr', tendencia: 'tendencia', institucional: 'institucional', noticias: 'noticias', calendario: 'calendario' };
const CHIPS: { id: keyof Capas; nombre: string; color: string }[] = [
  { id: 'tendencia', nombre: 'Medias y cruces', color: 'var(--sma20)' },
  { id: 'sr', nombre: 'Soportes / resistencias', color: 'var(--up)' },
  { id: 'institucional', nombre: 'Institucional', color: 'var(--cyan)' },
  { id: 'noticias', nombre: 'Noticias', color: 'var(--news)' },
  { id: 'calendario', nombre: 'Calendario', color: 'var(--muted)' },
  { id: 'operacion', nombre: 'Operación', color: 'var(--accent)' },
  { id: 'volumen', nombre: 'Volumen', color: 'var(--dim)' },
];

// Navegación por hash (#/screener, #/posiciones, #/ordenes): funciona con el botón Atrás y sin servidor (build:html)
const vistaDeHash = (): Vista => {
  const h = window.location.hash.replace(/^#\/?/, '');
  return h === 'posiciones' || h === 'ordenes' || h === 'clase' ? h : 'screener';
};

export default function StrategyScreenerPage() {
  const [vista, setVista] = useState<Vista>(vistaDeHash);
  useEffect(() => {
    const cambiar = () => { setVista(vistaDeHash()); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', cambiar);
    return () => window.removeEventListener('hashchange', cambiar);
  }, []);
  const [ticker, setTicker] = useState('TSLA');
  const [modo, setModo] = useState<Modo>('EMPRESA');
  const [filtro, setFiltro] = useState<StrategyId>('wheel');
  const [config, setConfig] = useState<Record<string, CoreConfig>>(configInicial);
  const [extra, setExtra] = useState({ operacion: true, volumen: true });
  const [rango, setRango] = useState(126);
  const [override, setOverride] = useState<Partial<PlanInput>>({});
  const [resaltado, setResaltado] = useState<Resaltado | null>(null);
  const [animar, setAnimar] = useState(0);

  // Velas y noticias reales del backend; mientras cargan (o si fallan) la gráfica usa la demo
  const mercado = useMercado(ticker);
  const a = analizar(ticker, mercado.datos);

  // Evaluaciones de la lista según el modo (los pesos solo cambian la suma, el resto viene de memoria)
  const grupos: Grupo[] = useMemo(() => {
    if (modo === 'EMPRESA') return [{ titulo: null, filas: ordenar(ESTRATEGIAS.map((e) => evaluar(a, e.id, config))) }];
    if (modo === 'ESTRATEGIA') return [{ titulo: null, filas: ordenar(PERFILES.map((p) => evaluar(analizar(p.ticker), filtro, config))) }];
    return ESTRATEGIAS.map((e) => ({ titulo: e.nombre, color: e.color, filas: ordenar(PERFILES.map((p) => evaluar(analizar(p.ticker), e.id, config))).slice(0, 3) }));
  }, [modo, filtro, config, a]);

  const [seleccion, setSeleccion] = useState<{ ticker: string; estrategia: StrategyId }>(() => ({ ticker: 'TSLA', estrategia: grupos[0].filas[0].estrategia }));
  const ev = evaluar(seleccion.ticker === ticker ? a : analizar(seleccion.ticker), seleccion.estrategia, config, override);
  const capas: Capas = {
    sr: config.sr.activo, tendencia: config.tendencia.activo, institucional: config.institucional.activo,
    noticias: config.noticias.activo, calendario: config.calendario.activo, operacion: extra.operacion, volumen: extra.volumen,
  };

  const elegir = (e: Evaluacion) => {
    setTicker(e.ticker);
    setSeleccion({ ticker: e.ticker, estrategia: e.estrategia });
    setOverride({});
    setAnimar((k) => k + 1);
  };

  const cambiarTicker = (t: string) => {
    if (vista !== 'screener') window.location.hash = '#/screener';
    setTicker(t);
    const mejor = ordenar(ESTRATEGIAS.map((e) => evaluar(analizar(t), e.id, config)))[0];
    setSeleccion({ ticker: t, estrategia: mejor.estrategia });
    setOverride({});
    setModo('EMPRESA');
  };

  const toggleCapa = (id: keyof Capas) => {
    const core = CAPA_CORE[id];
    if (core) setConfig((c) => ({ ...c, [core]: { ...c[core], activo: !c[core].activo } }));
    else setExtra((x) => ({ ...x, [id]: !x[id as 'operacion' | 'volumen'] }));
  };

  const planEnGrafica = seleccion.ticker === ticker ? ev.plan : null;

  return (
    <>
      <TopBar vista={vista} onTicker={cambiarTicker} />
      {vista === 'posiciones' && <main className="page"><PosicionesPage /></main>}
      {vista === 'ordenes' && <main className="page"><OrdenesPage /></main>}
         {vista === 'clase' && <main className="page"><Usuarios /></main>}
      {vista === 'screener' && <main className="page">
        <QuoteHeader a={a} />

        <section className="panel" aria-label="Gráfica histórica de velas">
          <div className="chart-bar">
            <b className="num" style={{ color: 'var(--text-strong)' }}>{ticker}</b>
            <span className="muted" style={{ fontSize: 12 }}>Diario</span>
            {mercado.cargando
              ? <span className="tag">Cargando velas…</span>
              : a.fuente === 'REAL'
                ? <span className="tag ok" title="GET /mercado/barras y GET /noticias. Institucional y calendario siguen siendo demo.">Velas reales · Alpaca IEX</span>
                : <span className="tag warn" title={mercado.motivoDemo ?? undefined}>DEMO{mercado.motivoDemo ? ` · ${mercado.motivoDemo.slice(0, 70)}` : ''}</span>}
            <div className="seg">
              {[[63, '3M'], [126, '6M']].map(([v, t]) => <button key={t} type="button" className={rango === v ? 'on' : ''} onClick={() => setRango(v as number)}>{t}</button>)}
            </div>
            <div className="layers" role="group" aria-label="Capas de la gráfica">
              {CHIPS.map((c) => (
                <button key={c.id} type="button" className={`chip ${capas[c.id] ? 'on' : ''}`} style={{ color: capas[c.id] ? undefined : 'var(--dim)' }} aria-pressed={capas[c.id]} onClick={() => toggleCapa(c.id)}>
                  <i style={{ background: c.color }} />{c.nombre}{a.fuente === 'REAL' && (c.id === 'institucional' || c.id === 'calendario') ? ' · demo' : ''}
                </button>
              ))}
            </div>
          </div>
          <CandleChart a={a} capas={capas} rango={rango} plan={planEnGrafica} colorPlan={colorEstrategia(seleccion.estrategia)} resaltado={resaltado} onResaltar={setResaltado} />
          <div className="legend">
            <span><i style={{ background: 'var(--sma20)' }} />SMA20</span>
            <span><i style={{ background: 'var(--sma50)' }} />SMA50</span>
            <span><i style={{ borderTop: '2px dashed var(--up)', height: 0 }} />Soporte</span>
            <span><i style={{ borderTop: '2px dashed var(--down)', height: 0 }} />Resistencia</span>
            <span><i style={{ background: 'var(--cyan)' }} />Institucional (▲ compra · ▼ venta, M USD)</span>
            <span><i style={{ background: 'var(--news)' }} />Noticia (R resultados · C calificación · L legal · P producto · D directivos · F fusiones)</span>
            <span><i style={{ background: 'var(--up)', opacity: 0.4, height: 8 }} />Zona de ganancia al vencimiento</span>
            <span><i style={{ borderTop: '2px dotted var(--amber)', height: 0 }} />Breakeven</span>
          </div>
        </section>

        {USAR_API && (
          <ApiRecomendaciones ticker={ticker} onVerEnGrafica={(t, e) => {
            setTicker(t);
            setSeleccion({ ticker: t, estrategia: e });
            setOverride({});
            setAnimar((k) => k + 1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }} />
        )}

        <h2 className="demo-t">Análisis visual {a.fuente === 'REAL' ? '(velas reales; institucional, calendario y fundamentales de demostración)' : '(datos de demostración)'}</h2>
        <div className="main">
          <CoresPanel config={config} lecturas={lecturas(a)} onCambiar={(id, c) => setConfig((x) => ({ ...x, [id]: c }))} onRestablecer={() => setConfig(configInicial())} />
          <div className="center">
            <StrategyList modo={modo} onModo={setModo} estrategia={filtro} onEstrategia={setFiltro} ticker={ticker} grupos={grupos} seleccion={seleccion} onElegir={elegir} />
            <ScoreBreakdown ev={ev} config={config} />
          </div>
          <OperationPanel key={`${seleccion.ticker}-${seleccion.estrategia}-${animar}`} ev={ev} animar={animar > 0}
            editado={Object.keys(override).length > 0} onCambiar={(o) => setOverride((x) => ({ ...x, ...o }))} onRestablecer={() => setOverride({})} />
        </div>

        <EventTables a={a} resaltado={resaltado} onResaltar={setResaltado} />
        <p className="foot">«Recomendaciones reales», las velas y las noticias vienen del backend (Alpaca paper). Institucional, calendario, fundamentales y el panel operativo de abajo son de demostración hasta que existan sus endpoints (ver QUE-DEBE-LLEVAR.md). Información educativa, no es asesoría de inversión. El sistema sugiere, la persona decide y ejecuta.</p>
      </main>}
    </>
  );
}
