// FIC: Mapa del mercado (estilo Finviz): cada cuadro es una empresa, agrupadas por sector. El tamaño es lo que se negocia
// en dólares (promedio de 20 días) y el color es cuánto subió (verde) o bajó (rojo) en el periodo elegido.
// Arriba el mapa y, a su derecha, el panel de Recomendaciones (las mejores empresas de cada estrategia, desplegables;
// clic → Screener con el contrato listo). Clic en un cuadro → abre el Screener para esa empresa. Abajo, las 4 estrategias
// de la empresa elegida (Alpaca vs. Webull) con botón "Preparar contrato". Datos: GET /mercado/mapa (una sola petición, 5 min de caché).
// FIC: Market heat map (Finviz style): tiles sized by dollar volume, colored by % change; click selects the company.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getMapa, type EmpresaMapa, type RespuestaMapa } from '../services/screenerApi';
import MapaRecomendaciones, { type BrokerComparado } from '../components/MapaRecomendaciones';
import RecomendacionesMercado from '../components/RecomendacionesMercado';
import { guardarBroker, leerBroker } from '../broker/broker';
import type { CoreConfig, StrategyId } from '../types/screener';
import '../styles/mapa.css';

type Periodo = '1d' | '1s' | '1m';
type Tamano = 'volumen' | 'igual';
const PERIODOS: [Periodo, string, number][] = [['1d', '1 día', 0.03], ['1s', '1 semana', 0.06], ['1m', '1 mes', 0.1]];

interface Rect { x: number; y: number; w: number; h: number }
interface Nodo<T> { valor: number; dato: T }

// ---------- Treemap "squarified" (Bruls, Huizing y van Wijk) ----------
const peor = (fila: number[], lado: number) => {
  const s = fila.reduce((a, b) => a + b, 0);
  const max = Math.max(...fila); const min = Math.min(...fila);
  return Math.max((lado * lado * max) / (s * s), (s * s) / (lado * lado * min));
};
function squarify<T>(nodos: Nodo<T>[], r: Rect): (Rect & { dato: T })[] {
  const total = nodos.reduce((a, n) => a + n.valor, 0);
  if (!nodos.length || total <= 0 || r.w <= 0 || r.h <= 0) return [];
  const escala = (r.w * r.h) / total;
  const items = [...nodos].sort((a, b) => b.valor - a.valor).map((n) => ({ area: n.valor * escala, dato: n.dato }));
  const salida: (Rect & { dato: T })[] = [];
  let { x, y, w, h } = r;
  let i = 0;
  while (i < items.length) {
    const lado = Math.min(w, h);
    const fila = [items[i]];
    i++;
    while (i < items.length && peor([...fila, items[i]].map((f) => f.area), lado) <= peor(fila.map((f) => f.area), lado)) { fila.push(items[i]); i++; }
    const suma = fila.reduce((a, f) => a + f.area, 0);
    if (w >= h) {
      const ancho = suma / h; let yy = y;
      for (const f of fila) { const alto = f.area / ancho; salida.push({ x, y: yy, w: ancho, h: alto, dato: f.dato }); yy += alto; }
      x += ancho; w -= ancho;
    } else {
      const alto = suma / w; let xx = x;
      for (const f of fila) { const ancho = f.area / alto; salida.push({ x: xx, y, w: ancho, h: alto, dato: f.dato }); xx += ancho; }
      y += alto; h -= alto;
    }
  }
  return salida;
}

// ---------- Color tipo Finviz: rojo ← gris → verde, saturado en ±tope ----------
const ROJOS = ['#f63538', '#bf4045', '#8b444e'];
const VERDES = ['#35764e', '#2f9e4f', '#30cc5a'];
const NEUTRO = '#414554';
const colorDe = (c: number | null, tope: number) => {
  if (c == null || !Number.isFinite(c)) return '#2a2f3a';
  const t = Math.max(-1, Math.min(1, c / tope));
  if (Math.abs(t) < 0.08) return NEUTRO;
  const k = Math.min(2, Math.floor(Math.abs(t) * 3));
  return t > 0 ? VERDES[k] : ROJOS[2 - k];
};
const pct = (c: number | null, d = 2) => (c == null ? '—' : `${c > 0 ? '+' : ''}${(c * 100).toFixed(d)}%`);
const usd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)} mil M` : `$${(x / 1e6).toFixed(0)} M`);

const cambioDe = (e: EmpresaMapa, p: Periodo) => (p === '1d' ? e.cambio_1d : p === '1s' ? e.cambio_1s : e.cambio_1m);

interface Props {
  onAbrir: (ticker: string, estrategia?: StrategyId) => void;
  /** Configuración de los cores del Screener: el semáforo de las recomendaciones se califica igual. */
  config?: Record<string, CoreConfig>;
}

export default function MapaPage({ onAbrir, config }: Props) {
  const [datos, setDatos] = useState<RespuestaMapa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [periodo, setPeriodo] = useState<Periodo>('1d');
  const [tamano, setTamano] = useState<Tamano>('volumen');
  const [sector, setSector] = useState<string>('');
  const [buscar, setBuscar] = useState('');
  const [tickerSeleccionado, setTickerSeleccionado] = useState('NVDA');
  const [hover, setHover] = useState<{ e: EmpresaMapa; x: number; y: number } | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const solicitudMapa = useRef<AbortController | null>(null);
  const [ancho, setAncho] = useState(1000);
  const seccionEstrategias = useRef<HTMLDivElement>(null);
  // Empresas que pasan (las mismas que quedan arriba en el panel de la derecha) con su mejor luz: el mapa las marca
  // con un punto verde o amarillo
  const [recomendadas, setRecomendadas] = useState<Map<string, 'VERDE' | 'AMARILLO'>>(new Map());

  // Preparar contrato: si el broker de la estrategia no es el activo, se cambia (eso recarga la app) y el Screener
  // abre la empresa y la estrategia desde el enlace #/screener?ticker=…&estrategia=…
  const preparar = (t: string, estrategia: StrategyId, broker: BrokerComparado) => {
    if (broker !== leerBroker() && guardarBroker(broker)) {
      window.location.hash = `#/screener?ticker=${encodeURIComponent(t)}&estrategia=${estrategia}`;
      window.location.reload();
      return;
    }
    onAbrir(t, estrategia);
  };
  const verEstrategias = (t: string) => {
    setTickerSeleccionado(t);
    seccionEstrategias.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const cargar = (refrescar = false) => {
    solicitudMapa.current?.abort();
    const ctrl = new AbortController();
    solicitudMapa.current = ctrl;
    setCargando(true); setError(null);
    void getMapa(refrescar, ctrl.signal)
      .then((d) => { if (!ctrl.signal.aborted) setDatos(d); })
      .catch((e: Error) => { if (!ctrl.signal.aborted) setError(e.message); })
      .finally(() => { if (!ctrl.signal.aborted) setCargando(false); });
  };
  useEffect(() => { cargar(); return () => solicitudMapa.current?.abort(); }, []);

  useLayoutEffect(() => {
    const el = caja.current; if (!el) return;
    const ro = new ResizeObserver(() => setAncho(el.clientWidth));
    ro.observe(el); setAncho(el.clientWidth);
    return () => ro.disconnect();
  }, [datos]);

  const tope = PERIODOS.find((p) => p[0] === periodo)![2];
  const alto = ancho < 640 ? Math.max(560, ancho * 1.3) : Math.max(460, Math.min(720, ancho * 0.52));
  const q = buscar.trim().toUpperCase();

  const empresas = useMemo(() => (datos?.empresas ?? []).filter((e) => !sector || e.sector === sector), [datos, sector]);

  // Primero se reparte el espacio entre sectores y luego, dentro de cada sector, entre sus empresas
  const layout = useMemo(() => {
    const valor = (e: EmpresaMapa) => (tamano === 'igual' ? 1 : Math.max(e.volumen_usd, 1));
    const grupos = new Map<string, EmpresaMapa[]>();
    for (const e of empresas) grupos.set(e.sector, [...(grupos.get(e.sector) ?? []), e]);
    const sectores = squarify([...grupos].map(([s, lista]) => ({ valor: lista.reduce((a, e) => a + valor(e), 0), dato: { s, lista } })), { x: 0, y: 0, w: ancho, h: alto });
    return sectores.map((r) => {
      const cab = r.h > 40 && r.w > 60 ? 16 : 0;
      const interior = { x: r.x + 1, y: r.y + cab + 1, w: Math.max(r.w - 2, 0), h: Math.max(r.h - cab - 2, 0) };
      return { ...r, cab, cuadros: squarify(r.dato.lista.map((e) => ({ valor: valor(e), dato: e })), interior) };
    });
  }, [empresas, tamano, ancho, alto]);

  const conCambio = (datos?.empresas ?? []).filter((e) => cambioDe(e, periodo) != null);
  const suben = [...conCambio].sort((a, b) => (cambioDe(b, periodo)! - cambioDe(a, periodo)!)).slice(0, 8);
  const bajan = [...conCambio].sort((a, b) => (cambioDe(a, periodo)! - cambioDe(b, periodo)!)).slice(0, 8);
  const nombrePeriodo = PERIODOS.find((p) => p[0] === periodo)![1];

  return (
    <section className="mapa" aria-label="Mapa del mercado">
      <div className="mapa-cab">
        <div>
          <h1>Mapa del mercado</h1>
          <p className="muted">
            {datos ? <>{datos.total} empresas · <span className="up">{datos.suben} suben</span> · <span className="down">{datos.bajan} bajan</span> hoy · datos de {datos.fuente ?? datos.broker}{datos.respaldo_alpaca ? <span title={datos.respaldo_alpaca}> (respaldo: {datos.broker} sin datos de mercado)</span> : null} · {new Date(datos.actualizado_en).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</> : cargando ? 'Cargando…' : 'Sin datos'}
          </p>
        </div>
        <div className="mapa-controles">
          <div className="seg" role="tablist" aria-label="Periodo">
            {PERIODOS.map(([id, n]) => <button key={id} type="button" role="tab" aria-selected={periodo === id} className={periodo === id ? 'on' : ''} onClick={() => setPeriodo(id)}>{n}</button>)}
          </div>
          <div className="seg" role="tablist" aria-label="Tamaño">
            <button type="button" role="tab" aria-selected={tamano === 'volumen'} className={tamano === 'volumen' ? 'on' : ''} onClick={() => setTamano('volumen')} title="Tamaño = dólares negociados al día (promedio 20 días)">Por volumen $</button>
            <button type="button" role="tab" aria-selected={tamano === 'igual'} className={tamano === 'igual' ? 'on' : ''} onClick={() => setTamano('igual')}>Iguales</button>
          </div>
          <select value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Sector">
            <option value="">Todos los sectores</option>
            {(datos?.sectores ?? []).map((s) => <option key={s.sector} value={s.sector}>{s.sector}</option>)}
          </select>
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Resaltar ticker…" aria-label="Resaltar ticker" />
          <button type="button" className="ghost" onClick={() => cargar(true)} disabled={cargando}>{cargando ? 'Cargando…' : 'Actualizar'}</button>
        </div>
      </div>

      {datos && (
        <div className="mapa-sectores" role="list" aria-label="Sectores">
          {datos.sectores.map((s) => (
            <button key={s.sector} type="button" role="listitem" className={`chip${sector === s.sector ? ' on' : ''}`} style={{ borderColor: colorDe(s.cambio_1d, 0.02) }}
              onClick={() => setSector(sector === s.sector ? '' : s.sector)} title={`${s.suben} suben · ${s.bajan} bajan`}>
              <i style={{ background: colorDe(s.cambio_1d, 0.02) }} />{s.sector} <b className={(s.cambio_1d ?? 0) >= 0 ? 'up' : 'down'}>{pct(s.cambio_1d)}</b>
            </button>
          ))}
        </div>
      )}

      {error && <p className="api-msg err" role="alert">No se pudo cargar el mapa: {error}</p>}
      {datos?.aviso_proveedor && <p className="api-msg" role="status">{datos.aviso_proveedor}</p>}
      {datos?.simulado && <p className="api-msg err" role="alert"><b>WEBULL SIMULADO:</b> los precios, porcentajes y volúmenes de este mapa son inventados para pruebas. No tomes decisiones financieras con ellos.</p>}

      <p className="mapa-ayuda muted">Clic en una empresa para preparar su contrato en el Screener · <span className="mapa-punto reco-VERDE" aria-hidden="true" /> recomendación que cumple · <span className="mapa-punto reco-AMARILLO" aria-hidden="true" /> cumple con advertencias (las mismas del panel de la derecha) · las estrategias de cada empresa están abajo del mapa.</p>
      <div className="mapa-cuerpo">
      <div className="mapa-izq">
      <div className="mapa-lienzo" ref={caja} style={{ height: alto }} onMouseLeave={() => setHover(null)}>
        {!datos && !error && <div className="mapa-vacio">Pidiendo precios de {'~'}110 empresas…</div>}
        {layout.map((s) => (
          <div key={s.dato.s} className="mapa-sector" style={{ left: s.x, top: s.y, width: s.w, height: s.h }}>
            {s.cab > 0 && <div className="mapa-sector-nombre">{s.dato.s.toUpperCase()}</div>}
            {s.cuadros.map((c) => {
              const ch = cambioDe(c.dato, periodo);
              const area = c.w * c.h;
              const fuente = Math.max(9, Math.min(28, Math.sqrt(area) / 4.2));
              const resaltado = q && c.dato.ticker.startsWith(q);
              const seleccionado = c.dato.ticker === tickerSeleccionado;
              const luzReco = recomendadas.get(c.dato.ticker.toUpperCase());
              const conReco = Boolean(luzReco);
              return (
                <button key={c.dato.ticker} type="button" className={`mapa-cuadro${resaltado ? ' resaltado' : ''}${seleccionado ? ' seleccionado' : ''}${q && !resaltado ? ' apagado' : ''}${luzReco ? ` reco reco-${luzReco}` : ''}`}
                  style={{ left: c.x - s.x, top: c.y - s.y, width: Math.max(c.w - 1, 0), height: Math.max(c.h - 1, 0), background: colorDe(ch, tope) }}
                  onClick={() => onAbrir(c.dato.ticker)}
                  onMouseMove={(ev) => { const r = caja.current!.getBoundingClientRect(); setHover({ e: c.dato, x: ev.clientX - r.left, y: ev.clientY - r.top }); }}
                  aria-label={`${c.dato.ticker} ${c.dato.nombre}: ${pct(ch)} en ${nombrePeriodo}${conReco ? `, tiene recomendación ${luzReco === 'VERDE' ? 'que cumple' : 'con advertencias'}` : ''}. Abrir en el Screener para preparar el contrato`}>
                  {c.w > 26 && c.h > 16 && <span className="t" style={{ fontSize: fuente }}>{c.dato.ticker}</span>}
                  {c.w > 40 && c.h > 32 && <span className="p" style={{ fontSize: Math.max(9, fuente * 0.62) }}>{pct(ch)}</span>}
                </button>
              );
            })}
          </div>
        ))}
        {hover && (
          <div className="mapa-tip" style={{ left: Math.min(hover.x + 14, ancho - 230), top: Math.min(hover.y + 14, alto - 150) }}>
            <b>{hover.e.ticker}</b> <span className="muted">{hover.e.nombre}</span>
            <div className="muted">{hover.e.sector}</div>
            <div className="num" style={{ fontSize: 18, margin: '4px 0' }}>${hover.e.precio.toFixed(2)}</div>
            <table><tbody>
              <tr><td>1 día</td><td className={(hover.e.cambio_1d ?? 0) >= 0 ? 'up' : 'down'}>{pct(hover.e.cambio_1d)}</td></tr>
              <tr><td>1 semana</td><td className={(hover.e.cambio_1s ?? 0) >= 0 ? 'up' : 'down'}>{pct(hover.e.cambio_1s)}</td></tr>
              <tr><td>1 mes</td><td className={(hover.e.cambio_1m ?? 0) >= 0 ? 'up' : 'down'}>{pct(hover.e.cambio_1m)}</td></tr>
              <tr><td>Volumen</td><td>{usd(hover.e.volumen_usd)}/día</td></tr>
            </tbody></table>
            <div className="muted" style={{ marginTop: 4 }}>Clic: preparar contrato de {hover.e.ticker} en el Screener</div>
          </div>
        )}
      </div>

      <div className="mapa-escala" aria-label="Escala de colores">
        <span>{pct(-tope, 0)}</span>
        {[...ROJOS, NEUTRO, ...VERDES].map((c) => <i key={c} style={{ background: c }} />)}
        <span>{pct(tope, 0)}</span>
        <span className="muted">· {datos?.nota ?? ''}</span>
      </div>
      </div>
      <RecomendacionesMercado onAbrir={(t, e) => onAbrir(t, e)} onTickers={setRecomendadas} config={config} />
      </div>

      <div ref={seccionEstrategias} className="mapa-estrategias">
        <MapaRecomendaciones ticker={tickerSeleccionado} tickers={(datos?.empresas ?? []).map((e) => e.ticker).sort()}
          onTicker={setTickerSeleccionado} onPreparar={preparar} config={config} />
      </div>

      {datos && (
        <div className="mapa-listas">
          {[['Más suben', suben], ['Más bajan', bajan]].map(([titulo, lista]) => (
            <div key={titulo as string} className="panel">
              <div className="panel-h"><h2>{titulo as string} · {nombrePeriodo}</h2></div>
              <table className="tbl"><tbody>
                {(lista as EmpresaMapa[]).map((e) => (
                  <tr key={e.ticker} onClick={() => verEstrategias(e.ticker)} style={{ cursor: 'pointer' }} title={`Ver estrategias de ${e.ticker}`}>
                    <td><b>{e.ticker}</b> <span className="muted">{e.nombre}</span></td>
                    <td className="muted">{e.sector}</td>
                    <td className="r num">${e.precio.toFixed(2)}</td>
                    <td className={`r num ${(cambioDe(e, periodo) ?? 0) >= 0 ? 'up' : 'down'}`}>{pct(cambioDe(e, periodo))}</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
