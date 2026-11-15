// FIC: Órdenes del broker (GET /orders): abiertas, cerradas o todas. Una orden abierta se puede cancelar (con
// confirmación y token). El client_order_id dice de qué posición salió (wheel-{id}-abrir, pmcc-{id}-rolar-2…).
// FIC: Broker orders (open / closed / all); open ones can be cancelled after confirmation.
import { useCallback, useEffect, useState } from 'react';
import { SesionBox, useSesion } from '../components/ApiRecomendaciones';
import { cancelarOrden, getOrdenes, type OrdenBroker } from '../services/screenerApi';

type Filtro = 'open' | 'closed' | 'all';
const FILTROS: [Filtro, string][] = [['open', 'Abiertas'], ['closed', 'Cerradas'], ['all', 'Todas']];
const CERRADAS = ['filled', 'canceled', 'cancelled', 'expired', 'rejected', 'done_for_day'];

const claseEstado = (e: string) => (e === 'filled' ? 'ok' : CERRADAS.includes(e) ? 'bad' : e === 'partially_filled' ? 'warn' : 'info');
const fechaHora = (v?: string | null) => (v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export default function OrdenesPage() {
  const [filtro, setFiltro] = useState<Filtro>('open');
  const [ordenes, setOrdenes] = useState<OrdenBroker[]>([]);
  const [broker, setBroker] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const sesion = useSesion();

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setCargando(true);
    setError(null);
    try {
      const r = await getOrdenes(filtro, signal);
      setOrdenes(r.ordenes ?? []);
      setBroker(r.broker);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setError((e as Error).message); setOrdenes([]); }
    } finally {
      setCargando(false);
    }
  }, [filtro]);

  useEffect(() => {
    const ac = new AbortController();
    cargar(ac.signal);
    return () => ac.abort();
  }, [cargar]);

  return (
    <section className="panel api" aria-label="Órdenes del broker">
      <div className="panel-h" style={{ flexWrap: 'wrap' }}>
        <h2>Órdenes</h2>
        {broker && <span className="tag info">{broker} paper</span>}
        <div className="seg" role="tablist" aria-label="Filtro de órdenes">
          {FILTROS.map(([id, nombre]) => (
            <button key={id} type="button" role="tab" aria-selected={filtro === id} className={filtro === id ? 'on' : ''} onClick={() => setFiltro(id)}>{nombre}</button>
          ))}
        </div>
        <span className="sp" />
        <button type="button" className="ghost" onClick={() => cargar()} disabled={cargando}>{cargando ? 'Cargando…' : 'Actualizar'}</button>
        <SesionBox />
      </div>

      {error && <p className="api-msg err" role="alert">{error}</p>}
      {msg && <p className={`api-msg ${msg.tipo}`} role="status">{msg.texto}</p>}

      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr><th>Creada</th><th>Símbolo</th><th>Lado</th><th>Tipo</th><th className="r">Cantidad</th><th className="r">Llenada</th><th className="r">Límite</th><th>Estado</th><th>Origen (client_order_id)</th><th className="r" /></tr>
          </thead>
          <tbody>
            {cargando && !ordenes.length && <tr><td colSpan={10} className="muted">Pidiendo órdenes al broker…</td></tr>}
            {!cargando && !error && !ordenes.length && <tr><td colSpan={10} className="muted">No hay órdenes {filtro === 'open' ? 'abiertas' : filtro === 'closed' ? 'cerradas' : ''}.</td></tr>}
            {ordenes.map((o) => {
              const estado = String(o.estado ?? '').toLowerCase();
              const abierta = !CERRADAS.includes(estado);
              return (
                <tr key={o.id}>
                  <td>{fechaHora(o.created_at)}</td>
                  <td className="num"><b>{o.simbolo ?? '(varias patas)'}</b></td>
                  <td>{o.lado ?? '—'}</td>
                  <td>{o.tipo ?? '—'}</td>
                  <td className="r num">{o.qty ?? '—'}</td>
                  <td className="r num">{o.filled_qty ?? '0'}</td>
                  <td className="r num">{o.limite ?? '—'}</td>
                  <td><span className={`tag ${claseEstado(estado)}`}>{estado || '—'}</span></td>
                  <td className="num muted">{o.cliente_orden_id ?? '—'}</td>
                  <td className="r">
                    {abierta && (
                      <button type="button" className="ghost" disabled={ocupado !== null || !sesion} title={sesion ? undefined : 'Inicia sesión para cancelar'}
                        onClick={async () => {
                          if (!window.confirm(`¿Cancelar la orden ${o.simbolo ?? o.id}?`)) return;
                          setOcupado(o.id);
                          setMsg(null);
                          try {
                            await cancelarOrden(o.id);
                            setMsg({ tipo: 'ok', texto: 'Cancelación enviada al broker. En la pestaña Posiciones, «Seguimiento» la deja como CANCELADA.' });
                            await cargar();
                          } catch (e) {
                            setMsg({ tipo: 'err', texto: (e as Error).message });
                          } finally {
                            setOcupado(null);
                          }
                        }}>{ocupado === o.id ? '…' : 'Cancelar'}</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
