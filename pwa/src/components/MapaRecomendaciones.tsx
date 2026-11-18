// Estrategias de una empresa en Mercado: tabla limpia de 4 estrategias × 2 brokers (Alpaca y Webull).
// Dos peticiones independientes (x-broker:alpaca y x-broker:webull). No guarda posiciones ni manda órdenes:
// "Preparar contrato" abre el Screener con esa empresa, esa estrategia y ese broker.
import { useEffect, useState } from 'react';
import { getNoticias, getRecomendaciones, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { Noticia, StrategyId } from '../types/screener';
import { ESTRATEGIAS } from '../lib/strategies';
import { ordenarNoticias, fechaNoticia } from '../lib/noticiasOrden';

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
}

// Una celda: lo que dijo un broker sobre una estrategia
function Celda({ r, b, estrategia, onPreparar }: { r: Resultado; b: BrokerComparado; estrategia: StrategyId; onPreparar: () => void }) {
  if (r.cargando) return <div className="est-celda" data-broker={NOMBRES[b]}><span className="est-badge cargando">Consultando…</span></div>;
  if (r.error || !r.data) return <div className="est-celda" data-broker={NOMBRES[b]}><span className="est-badge error">Sin datos</span></div>;
  const apta = r.data.estrategias_aptas?.find((e) => e.estrategia === estrategia);
  const no = r.data.estrategias_no_aptas?.find((e) => e.estrategia === estrategia);
  if (apta) {
    const motivo = apta.detalle?.[0]?.motivo ?? 'Contrato candidato disponible';
    const avisos = [apta.noticias, apta.tecnico].filter((x) => x && x.accion !== 'NINGUNA');
    return (
      <div className="est-celda" data-broker={NOMBRES[b]}>
        <span className="est-badge ok">✓ Apta</span>
        <p className="est-motivo" title={motivo}>{motivo}</p>
        {avisos.length > 0 && <p className="est-aviso">{avisos.map((x) => <span key={x!.motivo} title={x!.motivo}>{x!.accion}</span>)}</p>}
        <button type="button" className="est-preparar" onClick={onPreparar}>Preparar contrato →</button>
      </div>
    );
  }
  const motivo = no?.motivos?.join(' ') || 'No evaluada por el broker.';
  return (
    <div className="est-celda" data-broker={NOMBRES[b]}>
      <span className="est-badge no">No apta</span>
      <p className="est-motivo" title={motivo}>{motivo}</p>
    </div>
  );
}

export default function MapaRecomendaciones({ ticker, tickers, onTicker, onPreparar }: Props) {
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
          <p className="muted">Alpaca vs. Webull, cada uno con sus propios datos. Elige una estrategia apta y prepara el contrato en el Screener.</p>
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
            {IDS.map((b) => <Celda key={b} r={resultados[b]} b={b} estrategia={e.id} onPreparar={() => onPreparar(ticker, e.id, b)} />)}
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
