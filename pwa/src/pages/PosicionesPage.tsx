// FIC: Posiciones guardadas en el backend, por estrategia. Desde aquí se da seguimiento a la orden (pregunta al broker
// y actualiza la posición), se ejecuta un BORRADOR (con confirmación) o se elimina.
// FIC: Saved positions per strategy: follow-up, execute a draft (confirmed) or delete it.
import { useCallback, useEffect, useState } from 'react';
import type { StrategyId } from '../types/screener';
import { SesionBox, useSesion } from '../components/ApiRecomendaciones';
import { ajustarGamma, cerrarGamma, ejecutarDesdeLista, eliminarDesdeLista, listarPosiciones, ordenGamma, seguimientoPosicion } from '../services/screenerApi';

type Pestana = StrategyId | 'coberturas';
const PESTANAS: [Pestana, string][] = [
  ['wheel', 'The Wheel'], ['pmcc', 'PMCC'], ['ratio_backspread', 'Ratio / Backspread'], ['gamma_scalping', 'Gamma Scalping'], ['coberturas', 'Coberturas'],
];

// Todas las estrategias tienen /ejecutar en el backend (Gamma Scalping incluida)
const puedeEjecutar = (_p: Pestana) => true;
// Gamma Scalping: mientras la posición no está ABIERTA, "Seguimiento" pregunta por la orden (GET /:id/orden, que es la que
// pasa ENVIADA → ABIERTA); ya ABIERTA, pide la delta y el P/L (GET /:id/seguimiento).
const seguir = (p: Pestana, id: string, estado: string) =>
  (p === 'gamma_scalping' && estado !== 'ABIERTA' ? ordenGamma(id) : seguimientoPosicion(p, id));
const CON_ORDEN = ['ENVIADA', 'ABIERTA', 'ACTIVA', 'ASIGNADA'];

const fecha = (v: unknown) => (v ? String(v).slice(0, 10) : '—');

/** Resumen de las piernas en una línea: +1 C 170 · 2026-12-18 / −2 C 180 … */
const piernasTxt = (piernas: any[] | undefined): string => {
  if (!Array.isArray(piernas) || !piernas.length) return '';
  return piernas.map((p) => {
    const lado = String(p.accion ?? p.lado ?? p.posicion ?? '').toUpperCase();
    const signo = lado.startsWith('V') || lado.startsWith('S') || lado === 'CORTA' ? '−' : '+';
    const tipo = String(p.tipo ?? p.tipo_opcion ?? '').toUpperCase();
    const letra = tipo.startsWith('C') ? 'C' : tipo.startsWith('P') ? 'P' : tipo.slice(0, 3);
    return `${signo}${p.cantidad ?? p.contratos ?? 1} ${letra} ${p.strike ?? ''}${p.fecha_vencimiento ? ` · ${fecha(p.fecha_vencimiento)}` : ''}`;
  }).join('  ');
};

const detalle = (p: Pestana, x: Record<string, any>): string => {
  if (p === 'wheel') {
    if (x.tipo_operacion === 'ACCIONES') return `${x.cantidad_acciones ?? (x.contratos ?? 1) * 100} acciones · costo base ${x.costo_base_ajustado ?? '—'}`;
    return `${x.tipo_operacion === 'COVERED_CALL' ? 'Call cubierta' : 'Put'} ${x.strike} · vence ${fecha(x.fecha_vencimiento)} · prima ${x.prima_cobrada ?? '—'} · ${x.contratos ?? 1} contrato(s)`;
  }
  return piernasTxt(x.piernas) || `${x.estructura ?? x.tipo ?? ''} ${x.strike ?? ''} ${x.fecha_vencimiento ? `· vence ${fecha(x.fecha_vencimiento)}` : ''}`;
};

const tipoDe = (p: Pestana, x: Record<string, any>) => x.tipo_operacion ?? x.variante ?? x.estructura ?? x.tipo ?? (p === 'pmcc' ? 'PMCC' : '—');

const claseEstado = (e: string) => (e === 'ABIERTA' || e === 'ACTIVA' ? 'ok' : e === 'ENVIADA' ? 'info' : e === 'BORRADOR' ? '' : e === 'CANCELADA' ? 'bad' : 'warn');

export default function PosicionesPage() {
  const [pestana, setPestana] = useState<Pestana>('wheel');
  const [items, setItems] = useState<Record<string, any>[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ tipo: 'ok' | 'err'; texto: string; json?: unknown } | null>(null);
  const sesion = useSesion();

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setCargando(true);
    setError(null);
    try {
      setItems(await listarPosiciones(pestana, signal));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setError((e as Error).message); setItems([]); }
    } finally {
      setCargando(false);
    }
  }, [pestana]);

  useEffect(() => {
    const ac = new AbortController();
    setResultado(null);
    cargar(ac.signal);
    return () => ac.abort();
  }, [cargar]);

  const accion = async (id: string, nombre: string, fn: () => Promise<unknown>) => {
    setOcupado(id);
    setResultado(null);
    try {
      const r = await fn();
      setResultado({ tipo: 'ok', texto: `${nombre}: listo.`, json: r });
      await cargar();
    } catch (e) {
      setResultado({ tipo: 'err', texto: `${nombre}: ${(e as Error).message}` });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <section className="panel api" aria-label="Posiciones guardadas">
      <div className="panel-h" style={{ flexWrap: 'wrap' }}>
        <h2>Posiciones</h2>
        <div className="seg" role="tablist" aria-label="Estrategia">
          {PESTANAS.map(([id, nombre]) => (
            <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'on' : ''} onClick={() => setPestana(id)}>{nombre}</button>
          ))}
        </div>
        <span className="sp" />
        <button type="button" className="ghost" onClick={() => cargar()} disabled={cargando}>{cargando ? 'Cargando…' : 'Actualizar'}</button>
        <SesionBox />
      </div>

      {error && <p className="api-msg err" role="alert">{error}</p>}
      {resultado && <p className={`api-msg ${resultado.tipo}`} role="status">{resultado.texto}</p>}
      {resultado?.json != null && <details className="mini"><summary className="muted">Respuesta del backend</summary><pre className="json">{JSON.stringify(resultado.json, null, 2)}</pre></details>}

      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr><th>Empresa</th><th>Tipo</th><th>Estado</th><th>Detalle</th><th>Broker</th><th>Creada</th><th className="r">Acciones</th></tr>
          </thead>
          <tbody>
            {cargando && !items.length && <tr><td colSpan={7} className="muted">Pidiendo posiciones a la API…</td></tr>}
            {!cargando && !error && !items.length && <tr><td colSpan={7} className="muted">No hay posiciones guardadas de esta estrategia.</td></tr>}
            {items.map((x) => {
              const id = String(x._id ?? x.id);
              const estado = String(x.estado ?? '—').toUpperCase();
              const conOrden = CON_ORDEN.includes(estado) || Boolean(x.broker?.orden_id);
              return (
                <tr key={id}>
                  <td><b>{x.ticker}</b></td>
                  <td>{tipoDe(pestana, x)}</td>
                  <td><span className={`tag ${claseEstado(estado)}`}>{estado}</span></td>
                  <td className="num" style={{ whiteSpace: 'normal', minWidth: 220 }}>{detalle(pestana, x)}</td>
                  <td>{x.broker?.nombre ?? (x.broker?.orden_id ? 'ALPACA' : '—')}</td>
                  <td>{fecha(x.createdAt ?? x.fecha_apertura)}</td>
                  <td className="r" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    {conOrden && (
                      <button type="button" className="ghost" disabled={ocupado !== null}
                        onClick={() => accion(id, 'Seguimiento', () => seguir(pestana, id, estado))}>
                        {ocupado === id ? '…' : 'Seguimiento'}
                      </button>
                    )}
                    {pestana === 'gamma_scalping' && estado === 'ABIERTA' && (
                      <>
                        <button type="button" className="ghost" disabled={ocupado !== null || !sesion} title={sesion ? 'Rebalancea la delta con acciones' : 'Inicia sesión para ajustar'}
                          onClick={() => {
                            if (!window.confirm(`¿Rebalancear ${x.ticker}? Si la delta salió de la banda se manda al broker (PAPER) la compra o venta de acciones.`)) return;
                            accion(id, 'Ajustar', () => ajustarGamma(id));
                          }}>Ajustar</button>
                        <button type="button" className="ghost" disabled={ocupado !== null || !sesion} title={sesion ? undefined : 'Inicia sesión para cerrar'}
                          onClick={() => {
                            if (!window.confirm(`¿Cerrar ${x.ticker}? Se mandan a vender las opciones y se cierran las acciones de cobertura en el broker (PAPER).`)) return;
                            accion(id, 'Cerrar', () => cerrarGamma(id));
                          }}>Cerrar</button>
                      </>
                    )}
                    {estado === 'BORRADOR' && puedeEjecutar(pestana) && (
                      <button type="button" className="buy" disabled={ocupado !== null || !sesion} title={sesion ? undefined : 'Inicia sesión para ejecutar'}
                        onClick={() => {
                          if (!window.confirm(`¿Mandar la orden de ${x.ticker} (${tipoDe(pestana, x)}) al broker en PAPER?`)) return;
                          accion(id, 'Ejecutar', () => ejecutarDesdeLista(pestana, id));
                        }}>Ejecutar</button>
                    )}
                    {estado === 'BORRADOR' && (
                      <button type="button" className="ghost" disabled={ocupado !== null || !sesion} title={sesion ? undefined : 'Inicia sesión para eliminar'}
                        onClick={() => {
                          if (!window.confirm(`¿Eliminar el borrador de ${x.ticker}? No se puede deshacer.`)) return;
                          accion(id, 'Eliminar', () => eliminarDesdeLista(pestana, id));
                        }}>Eliminar</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 11.5, margin: '8px 2px 0' }}>
        «Seguimiento» le pregunta al broker cómo va la orden y actualiza la posición (por ejemplo ENVIADA → ABIERTA cuando se llena).
        En Gamma Scalping, «Ajustar» rebalancea la delta con acciones y «Cerrar» vende el straddle y las acciones de cobertura.
        Cerrar, rolar y avanzar el ciclo de las otras estrategias siguen en Swagger o en los archivos .http.
      </p>
    </section>
  );
}
