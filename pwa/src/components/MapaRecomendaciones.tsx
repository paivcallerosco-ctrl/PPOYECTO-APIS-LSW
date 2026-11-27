// Estrategias de una empresa en Mercado: tabla limpia de 4 estrategias × 2 brokers (Alpaca y Webull).
// Dos peticiones independientes (x-broker:alpaca y x-broker:webull). No guarda posiciones ni manda órdenes:
// "Preparar contrato" abre el Screener con esa empresa, esa estrategia y ese broker.
// SEMÁFORO (igual que el Screener): "Apta" solo quiere decir que el recomendador del backend encontró contrato. En las
// DOS columnas ese contrato se califica con los cores y la celda muestra la misma luz, estado, compatibilidad y vetos
// que mostrará la pestaña del Screener con ese broker:
//  - broker activo: mismo contrato (misma petición y caché que el Screener) y mismos datos de mercado (useMercado);
//  - el otro broker: su contrato (la respuesta de su columna) y SUS datos de mercado (useMercadoBroker, x-broker de ese
//    broker), que son los que usa el Screener cuando "Preparar contrato" cambia a ese broker.
// "No apta" es roja en las dos (igual que el Screener).
import { useEffect, useState } from 'react';
import { getNoticias, getRecomendaciones, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { CoreConfig, Evaluacion, Noticia, StrategyId } from '../types/screener';
import { ESTRATEGIAS } from '../lib/strategies';
import { ordenarNoticias, fechaNoticia } from '../lib/noticiasOrden';
import { leerBroker } from '../broker/broker';
import { semaforo, type Semaforo as SemaforoT } from '../lib/semaforo';
import { analizar } from '../lib/analisis';
import { configInicial, evaluar } from '../lib/cores';
import { filasDeEmpresa, type FilaRecomendada } from '../lib/recomendador';
import { recomendacionDeEmpresa } from '../hooks/useRecomendaciones';
import useMercado, { pedirCadena, type EstadoMercado } from '../hooks/useMercado';
import useMercadoBroker, { pedirCadenaBroker } from '../hooks/useMercadoBroker';
import Semaforo from './Semaforo';

interface Resultado { cargando: boolean; data: RespuestaRecomendaciones | null; error: string | null }
const vacio = (): Resultado => ({ cargando: true, data: null, error: null });
export type BrokerComparado = 'alpaca' | 'webull';
const IDS: BrokerComparado[] = ['alpaca', 'webull'];
const NOMBRES: Record<BrokerComparado, string> = { alpaca: 'Alpaca', webull: 'Webull' };

const enlaceSeguro = (url: string | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
const dinero = (n: number | undefined | null) => (typeof n === 'number' && Number.isFinite(n) ? `$${n.toFixed(2)}` : '—');

interface Props {
  ticker: string;
  tickers: string[];
  onTicker: (t: string) => void;
  onPreparar: (ticker: string, estrategia: StrategyId, broker: BrokerComparado) => void;
  /** Configuración de los cores del Screener, para calificar igual. */
  config?: Record<string, CoreConfig>;
}

const TEXTO_ESTADO: Record<Evaluacion['estado'], string> = { OPERABLE: 'OPERABLE', VIGILAR: 'VIGILAR', NO_RECOMENDADA: 'NO RECOM.', BLOQUEADA: 'BLOQUEADA' };

/** Calificación con los cores de una estrategia en el broker activo (null = todavía calificando). */
interface Calif { s: SemaforoT | null; ev: Evaluacion | null }

// Una celda: lo que dijo un broker sobre una estrategia
function Celda({ r, b, estrategia, onPreparar, calif }: { r: Resultado; b: BrokerComparado; estrategia: StrategyId; onPreparar: () => void; calif: Calif }) {
  if (r.cargando) return <div className="est-celda" data-broker={NOMBRES[b]}><span className="est-badge cargando">Consultando…</span></div>;
  if (r.error || !r.data) return <div className="est-celda" data-broker={NOMBRES[b]}><span className="est-badge error">Sin datos</span></div>;
  const apta = r.data.estrategias_aptas?.find((e) => e.estrategia === estrategia);
  const no = r.data.estrategias_no_aptas?.find((e) => e.estrategia === estrategia);
  if (apta) {
    const motivo = apta.detalle?.[0]?.motivo ?? 'Contrato candidato disponible';
    const avisos = [apta.noticias, apta.tecnico].filter((x) => x && x.accion !== 'NINGUNA');
    const { s, ev } = calif;
    return (
      <div className="est-celda" data-broker={NOMBRES[b]} data-luz={s?.luz ?? 'PENDIENTE'}>
        {s
          ? <span className={`est-badge luz luz-${s.luz}`} title={`${s.titulo}: ${s.motivo}`}>
              <Semaforo s={s} /> {s.titulo}{ev ? <> · {TEXTO_ESTADO[ev.estado]} · <span className="num">{ev.sinCores ? '—' : ev.compatibilidad.toFixed(1)}</span></> : null}
            </span>
          : <span className="est-badge cargando">Calificando con los cores…</span>}
        {s && s.luz !== 'VERDE' && <p className={`est-motivo luz-${s.luz}`} title={s.motivo}>{s.luz === 'ROJO' ? 'No cumple: ' : 'Advertencias: '}{s.motivo}</p>}
        <p className="est-motivo" title={motivo}>{motivo}</p>
        {avisos.length > 0 && <p className="est-aviso">{avisos.map((x) => <span key={x!.motivo} title={x!.motivo}>{x!.accion}</span>)}</p>}
        <button type="button" className="est-preparar" onClick={onPreparar}>Preparar contrato →</button>
      </div>
    );
  }
  const motivo = no?.motivos?.join(' ') || 'No evaluada por el broker.';
  const s = semaforo(null, { descartada: motivo });
  return (
    <div className="est-celda" data-broker={NOMBRES[b]} data-luz="ROJO">
      <span className="est-badge luz luz-ROJO" title={`${s?.titulo}: ${motivo}`}><Semaforo s={s} /> No apta</span>
      <p className="est-motivo" title={motivo}>{motivo}</p>
    </div>
  );
}

export default function MapaRecomendaciones({ ticker, tickers, onTicker, onPreparar, config }: Props) {
  const activo = leerBroker();
  const [configBase] = useState(configInicial);
  const cfg = config ?? configBase;
  // Broker activo: mismo contrato (modo EMPRESA, misma caché) y mismos datos de mercado que usa el Screener
  const mercado = useMercado(ticker, true);
  // Otro broker: sus propios datos de mercado (caché aparte), los que usará el Screener al cambiar a ese broker
  const mercadoAlpaca = useMercadoBroker(ticker, activo === 'alpaca' ? null : 'alpaca');
  const mercadoWebull = useMercadoBroker(ticker, activo === 'webull' ? null : 'webull');
  const datosDe = (b: BrokerComparado): EstadoMercado => (b === activo ? mercado : b === 'alpaca' ? mercadoAlpaca : mercadoWebull);
  const [empresa, setEmpresa] = useState<{ ticker: string; filas: FilaRecomendada[] | null; error: string | null } | null>(null);
  const [resultados, setResultados] = useState<Record<BrokerComparado, Resultado>>({ alpaca: vacio(), webull: vacio() });
  const [version, setVersion] = useState(0);
  const [noticias, setNoticias] = useState<{ cargando: boolean; lista: Omit<Noticia, 'idx'>[]; error: string | null }>({ cargando: true, lista: [], error: null });

  useEffect(() => {
    let vigente = true;
    const ctrl = new AbortController();
    setResultados({ alpaca: vacio(), webull: vacio() });
    setNoticias({ cargando: true, lista: [], error: null });
    void getNoticias(ticker, ctrl.signal)
      .then((lista) => { if (vigente) setNoticias({ cargando: false, lista, error: null }); })
      .catch((e: Error) => { if (vigente && e.name !== 'AbortError') setNoticias({ cargando: false, lista: [], error: e.message }); });
    for (const b of IDS) {
      void getRecomendaciones({ ticker, refrescar: version > 0 }, ctrl.signal, b)
        .then((data) => {
          if (data.broker !== b || data.modo !== 'EMPRESA' || data.ticker !== ticker) throw new Error('El servidor devolvió datos de otro broker o ticker; se rechazó la respuesta.');
          if (vigente) setResultados((r) => ({ ...r, [b]: { cargando: false, data, error: null } }));
        })
        .catch((e: Error) => { if (vigente && e.name !== 'AbortError') setResultados((r) => ({ ...r, [b]: { cargando: false, data: null, error: e.message } })); });
    }
    return () => { vigente = false; ctrl.abort(); };
  }, [ticker, version]);

  useEffect(() => {
    let vivo = true;
    setEmpresa(null);
    recomendacionDeEmpresa(ticker)
      .then((rr) => { if (vivo) setEmpresa({ ticker, filas: filasDeEmpresa(rr, ticker), error: null }); })
      .catch((e: Error) => { if (vivo) setEmpresa({ ticker, filas: null, error: e.message }); });
    return () => { vivo = false; };
  }, [ticker, version]);

  /** Contrato del recomendador de un broker: el activo con la caché del Screener; el otro, la respuesta de su columna. */
  const filasDe = (b: BrokerComparado): { filas: FilaRecomendada[] | null; error: string | null } | null => {
    if (b === activo) return empresa && empresa.ticker === ticker ? empresa : null;
    const r = resultados[b];
    if (r.cargando) return null;
    return r.data ? { filas: filasDeEmpresa(r.data, ticker), error: null } : { filas: null, error: r.error ?? 'sin respuesta' };
  };

  /** Calificación con los cores de una estrategia en un broker, igual que la pestaña del Screener con ese broker. */
  const calificar = (estrategia: StrategyId, b: BrokerComparado): Calif => {
    const emp = filasDe(b);
    if (!emp) return { s: null, ev: null };
    if (emp.error) return { s: semaforo(null, { error: emp.error }), ev: null };
    const fila = emp.filas?.find((f) => f.estrategia === estrategia) ?? null;
    if (!fila?.override) return { s: semaforo(null, { descartada: fila?.motivo || 'El recomendador no encontró un contrato válido.' }), ev: null };
    const st = datosDe(b);
    if (!st.datos) return { s: st.error ? semaforo(null, { error: st.error }) : null, ev: null };
    const ev = evaluar(analizar(st.datos), estrategia, cfg, fila.override);
    if (st.datos.cargandoExtras || ev.plan.faltanCadenas.length) return { s: null, ev };
    return { s: semaforo(ev, { avisoCapital: fila.avisoCapital }), ev };
  };
  const califs = Object.fromEntries(IDS.map((b) => [b, Object.fromEntries(ESTRATEGIAS.map((e) => [e.id, calificar(e.id, b)]))])) as Record<BrokerComparado, Record<StrategyId, Calif>>;
  // Cadenas que falten para el contrato (por ejemplo, un vencimiento semanal), cada una con su broker
  const faltan = IDS.flatMap((b) => ESTRATEGIAS.flatMap((e) => (califs[b][e.id].ev?.plan.faltanCadenas ?? []).map((v) => `${b}|${v}`)));
  useEffect(() => {
    faltan.forEach((k) => { const [b, v] = k.split('|'); if (b === activo) pedirCadena(ticker, v); else pedirCadenaBroker(ticker, b, v); });
  }, [ticker, faltan.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const opciones = tickers.includes(ticker) ? tickers : [ticker, ...tickers];
  const titulares = noticias.lista.length
    ? ordenarNoticias(noticias.lista).slice(0, 8)
    : (resultados.alpaca.data?.noticias?.titulares ?? resultados.webull.data?.noticias?.titulares ?? []).slice(0, 6);
  const simulado = resultados.webull.data?.fuente_datos?.acciones?.includes('SIMULADO');

  return (
    <section className="mapa-rec" aria-label={`Estrategias de ${ticker}`}>
      <div className="mapa-rec-cab">
        <div>
          <h2>
            Estrategias de{' '}
            <select className="est-ticker" value={ticker} onChange={(e) => onTicker(e.target.value)} aria-label="Empresa a analizar">
              {opciones.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </h2>
          <p className="muted">Alpaca vs. Webull, cada uno con sus propios datos. Cada contrato se califica con los cores (mismo semáforo que el Screener con ese broker). Elige una estrategia y prepara el contrato en el Screener.</p>
        </div>
        <div className="mapa-rec-acciones">
          <button type="button" className="ghost" onClick={() => setVersion((v) => v + 1)}>Actualizar</button>
        </div>
      </div>

      {simulado && <p className="estado down" role="alert">Webull está en modo SIMULADO: precios y contratos generados localmente, no son cotizaciones reales.</p>}
      {IDS.filter((b) => resultados[b].error).map((b) => (
        <p key={b} className="estado down" role="alert">{NOMBRES[b]}: {resultados[b].error}</p>
      ))}

      <div className="est-tabla" role="table" aria-label={`Estrategias de ${ticker} por broker`}>
        <div className="est-fila est-encabezado" role="row">
          <div role="columnheader">Estrategia</div>
          {IDS.map((b) => (
            <div key={b} role="columnheader">
              {NOMBRES[b]} <span className="muted">· {dinero(resultados[b].data?.precio)}</span>
            </div>
          ))}
        </div>
        {ESTRATEGIAS.map((e) => (
          <div className="est-fila" role="row" key={e.id}>
            <div className="est-nombre" role="rowheader">
              <b><i style={{ background: e.color }} />{e.nombre}</b>
              <span className="muted">{e.descripcion}</span>
            </div>
            {IDS.map((b) => <Celda key={b} r={resultados[b]} b={b} estrategia={e.id} onPreparar={() => onPreparar(ticker, e.id, b)}
              calif={califs[b][e.id]} />)}
          </div>
        ))}
      </div>

      <details className="est-mas">
        <summary>Fuentes de datos y técnico</summary>
        <div className="est-fuentes">
          {IDS.map((b) => {
            const d = resultados[b].data;
            return (
              <div key={b}>
                <b>{NOMBRES[b]}</b>
                {d ? <p className="muted">
                  {d.fuente_datos?.acciones || 'Origen de precios no informado'}<br />
                  {d.fuente_datos?.opciones || 'Origen de opciones no informado'}
                  {d.fuente_datos?.respaldo_alpaca ? <><br />{d.fuente_datos.respaldo_alpaca}</> : null}
                  {d.tecnico ? <><br />Técnico: {d.tecnico.sesgo ?? 'sin sesgo'}</> : null}
                  <br />Actualizado: {new Date(d.actualizado_en).toLocaleString('es-MX')}
                </p> : <p className="muted">{resultados[b].cargando ? 'Consultando…' : 'Sin respuesta.'}</p>}
              </div>
            );
          })}
        </div>
      </details>

      <details className="est-mas">
        <summary>Noticias de {ticker} {titulares.length ? `(${titulares.length})` : ''}</summary>
        {titulares.length ? (
          <ul className="est-noticias">{titulares.map((n, i) => (
            <li key={`${n.fecha}-${i}`}>
              {enlaceSeguro(n.url) ? <a href={enlaceSeguro(n.url)!} target="_blank" rel="noopener noreferrer">{n.titular}</a> : n.titular}
              <span className="muted"> · {n.fuente || 'Alpaca'} · {fechaNoticia(n)}</span>
            </li>
          ))}</ul>
        ) : <p className="muted">{noticias.cargando ? 'Consultando noticias…' : noticias.error ? `No se pudieron consultar: ${noticias.error}` : 'Sin noticias recientes.'}</p>}
      </details>
    </section>
  );
}
