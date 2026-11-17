// Lectura de recomendaciones desde el mapa. Dos peticiones independientes:
// Webull usa x-broker:webull; Alpaca usa x-broker:alpaca.
// No guarda posiciones ni manda órdenes; el broker operativo se elige aparte en la barra superior.
import { useEffect, useState } from 'react';
import { getNoticias, getRecomendaciones, type RespuestaRecomendaciones } from '../services/screenerApi';
import type { Noticia } from '../types/screener';
import { nombreEstrategia } from '../lib/strategies';

interface Resultado {
  cargando: boolean;
  data: RespuestaRecomendaciones | null;
  error: string | null;
}
const vacio = (): Resultado => ({ cargando: true, data: null, error: null });
type BrokerComparado = 'alpaca' | 'webull';
const IDS: BrokerComparado[] = ['alpaca', 'webull'];
const NOMBRES: Record<BrokerComparado, string> = { alpaca: 'Alpaca', webull: 'Webull' };

const enlaceSeguro = (url: string | undefined): string | null =>
  url && /^https?:\/\//i.test(url) ? url : null;
const numero = (n: number | undefined | null) =>
  typeof n === 'number' && Number.isFinite(n) ? `$${n.toFixed(2)}` : '—';

export default function MapaRecomendaciones({ ticker, onAnalisis }: { ticker: string; onAnalisis: () => void }) {
  const [resultados, setResultados] = useState<Record<BrokerComparado, Resultado>>({ alpaca: vacio(), webull: vacio() });
  const [version, setVersion] = useState(0);
  const [noticiasApi, setNoticiasApi] = useState<{ cargando: boolean; lista: Omit<Noticia, 'idx'>[]; error: string | null }>({ cargando: true, lista: [], error: null });

  useEffect(() => {
    let vigente = true;
    const ctrl = new AbortController();
    setResultados({ alpaca: vacio(), webull: vacio() });
    setNoticiasApi({ cargando: true, lista: [], error: null });
    // La lista de noticias no depende de que un broker pueda recomendar contratos.
    void getNoticias(ticker, ctrl.signal)
      .then((lista) => { if (vigente) setNoticiasApi({ cargando: false, lista, error: null }); })
      .catch((e: Error) => { if (vigente && e.name !== 'AbortError') setNoticiasApi({ cargando: false, lista: [], error: e.message }); });
    const actualizar = (b: BrokerComparado, parcial: Resultado) => {
      if (vigente) setResultados((r) => ({ ...r, [b]: parcial }));
    };
    // Solo dos consultas por selección (no se consultan las 110 empresas del mapa).
    for (const b of IDS) {
      void getRecomendaciones({ ticker, refrescar: version > 0 }, ctrl.signal, b)
        .then((data) => {
          if (data.broker !== b || data.modo !== 'EMPRESA' || data.ticker !== ticker) {
            throw new Error('El servidor devolvió datos de otro broker o ticker; se rechazó la respuesta.');
          }
          actualizar(b, { cargando: false, data, error: null });
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') actualizar(b, { cargando: false, data: null, error: e.message });
        });
    }
    return () => { vigente = false; ctrl.abort(); };
  }, [ticker, version]);

  // Las noticias pertenecen a Alpaca incluso al comparar contratos de Webull.
  const news = resultados.alpaca.data?.noticias ?? resultados.webull.data?.noticias;
  const fuenteNoticias = noticiasApi.lista.length ? 'alpaca' : resultados.alpaca.data?.fuente_noticias ?? resultados.webull.data?.fuente_noticias;

  return (
    <section className="mapa-rec" aria-label={`Recomendaciones en el mapa para ${ticker}`}>
      <div className="mapa-rec-cab">
        <div>
          <h2>Recomendaciones de {ticker} · Alpaca vs. Webull</h2>
          <p className="muted">Selecciona una empresa del mapa para comparar las 4 estrategias. Cada broker se consulta por separado; no se envían órdenes.</p>
        </div>
        <div className="mapa-rec-acciones">
          <button type="button" className="ghost" onClick={() => setVersion((v) => v + 1)}>Actualizar análisis</button>
          <button type="button" onClick={onAnalisis} title="Abrir gráficas y contratos en el screener">Análisis detallado</button>
        </div>
      </div>
      <div className="mapa-rec-grid">
        {IDS.map((b) => {
          const r = resultados[b];
          const data = r.data;
          return (
            <div className="mapa-rec-broker" key={b} aria-label={`Recomendaciones de ${NOMBRES[b]}`}>
              <h3>{NOMBRES[b]} <span className="muted">· datos y contratos de {NOMBRES[b]}{b === 'alpaca' ? ' (IEX / indicative según plan)' : ''}</span></h3>
              {r.cargando ? <p className="estado muted" role="status">Consultando estrategias de {NOMBRES[b]}…</p> : null}
              {r.error ? <p className="estado down" role="alert">No se pudieron cargar las estrategias de {NOMBRES[b]}: {r.error}</p> : null}
              {data ? <>
                <div className="fuentes">Precio: {numero(data.precio)} · Actualizado: {new Date(data.actualizado_en).toLocaleString('es-MX')}<br />
                  {data.fuente_datos?.acciones || 'Origen de precios no informado'}<br />
                  {data.fuente_datos?.opciones || 'Origen de opciones no informado'}
                  {data.fuente_datos?.respaldo_alpaca ? <p className="muted">{data.fuente_datos.respaldo_alpaca}</p> : null}
                </div>
                {!data.estrategias_aptas?.length && !data.estrategias_no_aptas?.length && <p className="estado muted">El broker no devolvió ninguna estrategia evaluada.</p>}
                {(data.estrategias_aptas ?? []).map((e) => (
                  <div className="mapa-rec-linea apta" key={e.estrategia}>
                    <b>{nombreEstrategia(e.estrategia)}</b> <span className="up"> · Cumple filtros base</span>
                    <p>{e.detalle?.[0]?.motivo ?? 'Contrato candidato disponible'}</p>
                    {e.noticias?.accion !== 'NINGUNA' && e.noticias ? <p>Noticias: {e.noticias.accion} · {e.noticias.motivo}</p> : null}
                    {e.tecnico?.accion !== 'NINGUNA' && e.tecnico ? <p>Técnico: {e.tecnico.accion} · {e.tecnico.motivo}</p> : null}
                  </div>
                ))}
                {(data.estrategias_no_aptas ?? []).map((e) => (
                  <div className="mapa-rec-linea descartada" key={e.estrategia}>
                    <b>{nombreEstrategia(e.estrategia)}</b> <span className="muted"> · No apta</span>
                    <p>{e.motivos?.join(' ') || 'No cumple los criterios del recomendador.'}</p>
                  </div>
                ))}
              </> : null}
            </div>
          );
        })}
      </div>
      <div className="mapa-rec-news">
        <h3>Noticias de {ticker} · proveedor: {fuenteNoticias === 'alpaca' ? 'Alpaca' : 'no disponible'} (medio original indicado por titular)</h3>
        {noticiasApi.lista.length ? (
          <ul>{[...noticiasApi.lista].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 8).map((n, i) => (
            <li key={`${n.fecha}-${i}`}>{enlaceSeguro(n.url) ? <a href={enlaceSeguro(n.url)!} target="_blank" rel="noopener noreferrer">{n.titular}</a> : n.titular}
              <span className="muted"> · {n.fuente || 'Alpaca'} · {n.fecha}</span>
            </li>
          ))}</ul>
        ) : news?.titulares?.length ? (
          <ul>{news.titulares.slice(0, 6).map((n, i) => (
            <li key={`${n.fecha}-${i}`}>{enlaceSeguro(n.url) ? <a href={enlaceSeguro(n.url)!} target="_blank" rel="noopener noreferrer">{n.titular}</a> : n.titular}
              <span className="muted"> · {n.fuente || 'Alpaca'} · {new Date(n.fecha).toLocaleDateString('es-MX')}</span>
            </li>
          ))}</ul>
        ) : <p className="muted">{noticiasApi.cargando ? 'Consultando noticias de Alpaca…' : noticiasApi.error ? `Alpaca no respondió: ${noticiasApi.error}` : 'No se encontraron noticias recientes en Alpaca para este ticker.'}</p>}
      </div>
    </section>
  );
}
