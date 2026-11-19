// FIC: Posiciones guardadas en el backend, por estrategia. Desde aquí se da seguimiento a la orden (pregunta al broker
// y actualiza la posición), se ejecuta un BORRADOR (con confirmación) o se elimina. En The Wheel, una opción ABIERTA
// se puede cerrar (recomprar), rolar, o marcar qué pasó al vencer (asignación / expiración / ejercicio), y se ve el
// resumen del ciclo completo. En PMCC se puede rolar la call corta.
// FIC: Saved positions per strategy: follow-up, execute a draft (confirmed) or delete it.
import { useCallback, useEffect, useState } from 'react';
import type { StrategyId } from '../types/screener';
import { useSesion } from '../components/ApiRecomendaciones';
import {
  ajustarGamma, avanzarWheel, cerrarGamma, cerrarWheel, ejecutarDesdeLista, eliminarDesdeLista, listarPosiciones, ordenGamma,
  resumenCiclo, rolarPosicion, seguimientoPosicion,
} from '../services/screenerApi';
import BackspreadPage from './backspreadPage';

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
  const [subPestanaRatio, setSubPestanaRatio] =
  useState<'ratio' | 'backspread'>('ratio');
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

  /** Texto corto con lo que regresa el resumen del ciclo (P&L y primas). */
  const textoCiclo = (r: Record<string, any>) => {
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? `$${v.toFixed(2)}` : '—');
    return `Ciclo ${r?.estado_general ?? '—'}: primas cobradas ${n(r?.primas_totales_cobradas)} · recompras ${n(r?.costos_recompra)} · `
      + `P&L realizado ${n(r?.pl_realizado_estimado)}${r?.costo_base_ajustado != null ? ` · costo base ${n(r.costo_base_ajustado)}` : ''} · ${r?.historial?.length ?? 0} operación(es).`;
  };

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
      </div>

              {pestana === 'ratio_backspread' && (
        <div className="seg" role="tablist" aria-label="Tipo de estrategia">
          <button
            type="button"
            role="tab"
            aria-selected={subPestanaRatio === 'ratio'}
            className={subPestanaRatio === 'ratio' ? 'on' : ''}
            onClick={() => setSubPestanaRatio('ratio')}
          >
            Ratio Spread
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subPestanaRatio === 'backspread'}
            className={subPestanaRatio === 'backspread' ? 'on' : ''}
            onClick={() => setSubPestanaRatio('backspread')}
          >
            Backspread
          </button>
        </div>
      )}
      {error && <p className="api-msg err" role="alert">{error}</p>}
      {resultado && <p className={`api-msg ${resultado.tipo}`} role="status">{resultado.texto}</p>}
      {resultado?.json != null && <details className="mini"><summary className="muted">Ver el detalle de la respuesta</summary><pre className="json">{JSON.stringify(resultado.json, null, 2)}</pre></details>}
      {!(pestana === 'ratio_backspread' && subPestanaRatio === 'backspread') && (
      <>
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr><th>Empresa</th><th>Tipo</th><th>Estado</th><th>Detalle</th><th>Broker</th><th>Creada</th><th className="r">Acciones</th></tr>
          </thead>
          <tbody>
            {cargando && !items.length && <tr><td colSpan={7} className="muted">Cargando posiciones…</td></tr>}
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
                  <td className="r" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {conOrden && (
                      <button type="button" className="ghost" disabled={ocupado !== null}
                        onClick={() => accion(id, 'Seguimiento', () => seguir(pestana, id, estado))}>
                        {ocupado === id ? '…' : 'Seguimiento'}
                      </button>
                    )}
                    {pestana === 'wheel' && estado === 'ABIERTA' && x.tipo_operacion !== 'ACCIONES' && (
                      <>
                        <button type="button" className="ghost" disabled={ocupado !== null || !sesion}
                          title={sesion ? 'Recompra la opción antes de que venza (por ejemplo, cuando ya ganaste el 50% de la prima)' : 'Inicia sesión para cerrar'}
                          onClick={() => {
                            const simulada = !x.broker?.orden_id;
                            let precio: number | undefined;
                            if (simulada) {
                              const t = window.prompt(`Posición simulada: ¿a qué precio por acción la recompras? (cobraste ${x.prima_cobrada ?? '—'})`, String(((Number(x.prima_cobrada) || 0) / 2).toFixed(2)));
                              if (t === null) return;
                              precio = Number(t);
                              if (!(precio >= 0)) { setResultado({ tipo: 'err', texto: 'Cerrar: escribe un precio válido (número ≥ 0).' }); return; }
                            } else if (!window.confirm(`¿Recomprar ${x.tipo_operacion === 'COVERED_CALL' ? 'la call' : 'el put'} ${x.strike} de ${x.ticker}? Se manda una orden límite al precio medio a ${x.broker?.nombre ?? 'el broker'} (PAPER).`)) return;
                            accion(id, 'Cerrar', () => cerrarWheel(id, x.broker?.nombre, precio));
                          }}>Cerrar</button>
                        <button type="button" className="ghost" disabled={ocupado !== null || !sesion || !x.broker?.orden_id}
                          title={!x.broker?.orden_id ? 'Rolar solo aplica a posiciones mandadas al broker' : sesion ? 'Recompra esta opción y vende otra más lejana en una sola orden' : 'Inicia sesión para rolar'}
                          onClick={() => {
                            if (!window.confirm(`¿Rolar ${x.tipo_operacion === 'COVERED_CALL' ? 'la call' : 'el put'} ${x.strike} de ${x.ticker}? El backend elige el contrato nuevo (más lejano, fuera del dinero) y manda una sola orden a ${x.broker?.nombre ?? 'el broker'} (PAPER).`)) return;
                            accion(id, 'Rolar', () => rolarPosicion('wheel', id, x.broker?.nombre));
                          }}>Rolar</button>
                        <select aria-label="Qué pasó al vencer" className="ghost" value="" disabled={ocupado !== null || !sesion}
                          title={sesion ? 'Registra qué pasó cuando venció la opción' : 'Inicia sesión'}
                          onChange={(e) => {
                            const a = e.target.value as 'ASIGNAR' | 'EXPIRAR' | 'EJERCER';
                            if (!a) return;
                            const que = a === 'EXPIRAR' ? 'expiró sin valor (te quedas la prima)' : a === 'ASIGNAR' ? 'te asignaron: compraste 100 acciones por contrato al strike' : 'te ejercieron: vendiste tus acciones al strike';
                            if (!window.confirm(`¿Registrar que ${x.ticker} ${x.strike} ${que}? Esto avanza el ciclo del Wheel.`)) return;
                            accion(id, a === 'EXPIRAR' ? 'Expiró' : a === 'ASIGNAR' ? 'Asignación' : 'Ejercicio', () => avanzarWheel(id, a));
                          }}>
                          <option value="">Al vencer…</option>
                          <option value="EXPIRAR">Expiró</option>
                          {x.tipo_operacion === 'COVERED_CALL' ? <option value="EJERCER">Me ejercieron</option> : <option value="ASIGNAR">Me asignaron</option>}
                        </select>
                      </>
                    )}
                    {pestana === 'wheel' && x.ciclo_id && (
                      <button type="button" className="ghost" disabled={ocupado !== null} title="P&L y primas del ciclo completo (put → acciones → call)"
                        onClick={async () => {
                          setOcupado(id); setResultado(null);
                          try { const r = await resumenCiclo(String(x.ciclo_id)); setResultado({ tipo: 'ok', texto: textoCiclo(r), json: r }); }
                          catch (e) { setResultado({ tipo: 'err', texto: `Ciclo: ${(e as Error).message}` }); }
                          finally { setOcupado(null); }
                        }}>Ciclo</button>
                    )}
                    {pestana === 'pmcc' && ['ABIERTA', 'ACTIVA'].includes(estado) && (
                      <button type="button" className="ghost" disabled={ocupado !== null || !sesion}
                        title={sesion ? 'Recompra la call corta y vende otra más lejana' : 'Inicia sesión para rolar'}
                        onClick={() => {
                          if (!window.confirm(`¿Rolar la call corta del PMCC de ${x.ticker}? Se manda una sola orden a ${x.broker?.nombre ?? 'el broker'} (PAPER).`)) return;
                          accion(id, 'Rolar', () => rolarPosicion('pmcc', id, x.broker?.nombre));
                        }}>Rolar</button>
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
        En The Wheel, «Cerrar» recompra la opción (regla del 50%), «Rolar» la cambia por una más lejana, «Al vencer…» registra
        si expiró o te asignaron/ejercieron, y «Ciclo» muestra el P&L del ciclo completo. En PMCC, «Rolar» cambia la call corta.
      </p>
        </>
    )}

    {pestana === 'ratio_backspread' && subPestanaRatio === 'backspread' && (
  <BackspreadPage />
  )}
    </section>
  );
}
