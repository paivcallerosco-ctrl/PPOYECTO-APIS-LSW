// FIC: Panel operativo: se precarga (delta, strike, fechas) al elegir una recomendación; el usuario puede ajustar,
// revisa y la manda en dos pasos: 1) Guardar borrador (queda guardada, sin orden) y 2) Enviar a Alpaca paper, con
// confirmación. Las patas usan los contratos REALES de la cadena (precio medio bid/ask); si alguna no tiene cotización
// se avisa y no se puede mandar. Nunca se ejecuta sin la confirmación de la persona.
// Vetos de los cores: bloquean guardar un contrato armado o cambiado en la pantalla. Si el contrato es EXACTAMENTE el
// del recomendador del backend (bodyBackend, con precios reales de la cadena), los vetos se muestran como alertas y se
// puede guardar el borrador después de marcar que se leyeron; el backend vuelve a validar al guardar y al ejecutar.
// FIC: Order panel with the real save → confirm → execute flow (Alpaca paper).
import { useState } from 'react';
import type { Evaluacion, PlanInput } from '../types/screener';
import { colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { diasEntre, fechaCorta, fechaLarga, vencimientos } from '../lib/dates';
import { pasoStrike } from '../lib/quant';
import { n0, n2, pct, usd } from '../lib/format';
import { cuerpoParaGuardar } from '../lib/cuerpos';
import { nombreBroker } from '../broker/broker';
import { cancelarOrden, ejecutarPosicion, eliminarPosicion, ErrorApi, guardarPosicion } from '../services/screenerApi';
import { useSesion } from './ApiRecomendaciones';
import { strikesTxt } from './StrategyList';
import useVencimientos from '../hooks/useVencimientos';
import { DIAS_MAX_CONTRATO, avisoVencimiento, dentroDelMaximo, vencimientoMasCercano } from '../lib/vencimientosPanel';

interface Props {
  ev: Evaluacion;
  onCambiar: (o: Partial<PlanInput>) => void;
  onRestablecer: () => void;
  editado: boolean;
  animar: boolean;
  /** Lo que armó el recomendador del backend para guardar (se usa tal cual si no se cambió nada en el panel). */
  bodyBackend?: Record<string, unknown> | null;
  /** Vencimiento que eligió el recomendador (se marca "recomendado" en la lista) */
  venceRecomendado?: string | null;
}

const ETIQ: Record<string, [string, string?]> = {
  pmcc: ['Strike call corta', 'Strike LEAPS'],
  wheel: ['Strike put vendida'],
  ratio_backspread: ['Strike K2 (×2)', 'Strike K1'],
  gamma_scalping: ['Strike del straddle'],
};

/** Busca el id de la orden del broker en la respuesta de "ejecutar" (cada estrategia la regresa un poco distinto). */
export const idDeOrden = (r: unknown): string | null => {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  for (const k of ['orden_id', 'order_id', 'broker_order_id']) if (typeof o[k] === 'string') return o[k] as string;
  for (const k of ['orden', 'broker', 'order', 'posicion']) {
    const v = o[k];
    if (v && typeof v === 'object') {
      const id = (v as Record<string, unknown>).id;
      if (k !== 'posicion' && typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) return id;
      const dentro = idDeOrden(v);
      if (dentro) return dentro;
    }
  }
  return null;
};

export default function OperationPanel({ ev, onCambiar, onRestablecer, editado, animar, bodyBackend, venceRecomendado }: Props) {
  const [revisado, setRevisado] = useState(false);
  // La persona leyó las alertas (vetos) de un contrato del recomendador y aun así quiere guardar el borrador
  const [aceptaAlertas, setAceptaAlertas] = useState(false);
  const [guardada, setGuardada] = useState<string | null>(null);
  const [orden, setOrden] = useState<{ id: string | null; estado: string | null } | null>(null);
  const [ocupado, setOcupado] = useState<null | 'guardar' | 'ejecutar' | 'eliminar' | 'cancelar'>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);
  const sesion = useSesion();
  const p = ev.plan;
  const color = colorEstrategia(ev.estrategia);
  const { mensuales } = vencimientos(p.hoy);
  // Vencimientos REALES de Alpaca (semanales, mensuales y trimestrales). Mientras llegan, o si fallan, se ofrecen los
  // mensuales de siempre. El PMCC solo ofrece fechas antes de su LEAPS (la corta debe vencer primero).
  const reales = useVencimientos(p.ticker);
  const venceLeaps = ev.estrategia === 'pmcc' ? p.piernas.find((x) => x.accion === 'COMPRA' && x.tipo === 'CALL')?.vence ?? null : null;
  // Máximo 1 año (DIAS_MAX_CONTRATO): fechas más lejanas no se ofrecen.
  const opcionesVence = dentroDelMaximo(reales.lista ?? mensuales.map((v) => ({ fecha: v, dias: diasEntre(p.hoy, v), tipo: 'MENSUAL' as const, contratos: 0 })))
    .filter((v) => !venceLeaps || v.fecha < venceLeaps);
  if (!opcionesVence.some((v) => v.fecha === p.input.vence)) opcionesVence.push({ fecha: p.input.vence, dias: diasEntre(p.hoy, p.input.vence), tipo: 'MENSUAL', contratos: 0 });
  opcionesVence.sort((x, y) => x.fecha.localeCompare(y.fecha));
  const [diasTxt, setDiasTxt] = useState('');
  const avisoVence = avisoVencimiento(ev.estrategia, p.dteFin, { fecha: p.fechaFin, venceLeaps });
  const elegirVence = (fecha: string) => cambiar({ vence: fecha, strikePrincipal: undefined, strikeSecundario: ev.estrategia === 'pmcc' ? p.input.strikeSecundario : undefined });
  const paso = pasoStrike(p.spot);
  const neto = p.netoPorContrato * p.input.contratos;
  const colateral = ev.estrategia === 'wheel' ? p.strikePrincipal * 100 * p.input.contratos : Math.max(0, -neto);
  const cuerpo: ReturnType<typeof cuerpoParaGuardar> = bodyBackend ? { ok: true, body: bodyBackend } : cuerpoParaGuardar(p);
  const bloqueada = ev.estado === 'BLOQUEADA';
  // Contrato tal cual lo armó el recomendador del backend (sin cambios en el panel): sus vetos no impiden guardar
  const delRecomendador = !!bodyBackend;
  const bloqueaGuardar = bloqueada && (!delRecomendador || !aceptaAlertas);

  const cambiar = (o: Partial<PlanInput>) => { setRevisado(false); setAceptaAlertas(false); setMsg(null); onCambiar(o); };

  const correr = async (pasoActual: NonNullable<typeof ocupado>, fn: () => Promise<void>) => {
    setOcupado(pasoActual);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      const status = err instanceof ErrorApi ? err.status : 0;
      setMsg({ tipo: 'err', texto: status === 401 ? 'Tu sesión no es válida o venció: inicia sesión otra vez.' : (err as Error).message });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <aside className={`panel ops ${animar ? 'prefill' : ''}`} aria-label="Panel operativo">
      <div className="panel-h">
        <h2>Panel operativo</h2>
        <span className="sp" />
        {editado ? <button type="button" className="ghost" onClick={() => { setRevisado(false); onRestablecer(); }}>Restablecer sugerido</button> : <span className="tag info">Precargado</span>}
      </div>
      <div className="fields">
        <div className="field"><label>Empresa</label><output className="num">{p.ticker} · {n2(p.spot)}</output></div>
        <div className="field"><label>Estrategia</label><output style={{ color }}>{nombreEstrategia(ev.estrategia).replace(' / LEAPS', '')}</output></div>
        <div className="field">
          <label htmlFor="op-delta">Delta objetivo <em>real {Math.abs(p.deltaPrincipal).toFixed(2)}</em></label>
          <input id="op-delta" type="number" step={0.05} min={0.05} max={0.95} value={p.input.deltaObjetivo}
            onChange={(e) => cambiar({ deltaObjetivo: Number(e.target.value), strikePrincipal: undefined })} />
        </div>
        <div className="field">
          <label htmlFor="op-k1">{ETIQ[ev.estrategia][0]}</label>
          <input id="op-k1" type="number" step={paso} value={p.strikePrincipal} onChange={(e) => cambiar({ strikePrincipal: Number(e.target.value) })} />
        </div>
        {p.strikeSecundario != null && (
          <div className="field">
            <label htmlFor="op-k2">{ETIQ[ev.estrategia][1]}</label>
            <input id="op-k2" type="number" step={paso} value={p.strikeSecundario} onChange={(e) => cambiar({ strikeSecundario: Number(e.target.value) })} />
          </div>
        )}
        <div className="field">
          <label htmlFor="op-n">Contratos</label>
          <input id="op-n" type="number" min={1} max={50} value={p.input.contratos} onChange={(e) => cambiar({ contratos: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
        </div>
        <div className="field">
          <label htmlFor="op-ini">Fecha de inicio <em>entrada</em></label>
          <input id="op-ini" type="date" value={p.fechaInicio} max={p.fechaFin} onChange={(e) => e.target.value && cambiar({ fechaInicio: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="op-fin">Vencimiento <em>{p.dteFin} días{reales.lista ? ` · ${opcionesVence.length} fechas reales` : reales.error ? ' · solo mensuales' : ' · cargando fechas…'}</em></label>
          <select id="op-fin" value={p.input.vence} onChange={(e) => elegirVence(e.target.value)}>
            {opcionesVence.map((v) => (
              <option key={v.fecha} value={v.fecha}>
                {fechaLarga(v.fecha)} · {v.dias} d{v.tipo !== 'SEMANAL' ? ` · ${v.tipo.toLowerCase()}` : ' · semanal'}{v.fecha === venceRecomendado ? ' · recomendado' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="op-dias">Días al vencimiento <em>{reales.lista ? `máx. ${DIAS_MAX_CONTRATO} (1 año) · elige el real más cercano` : 'esperando la lista real'}</em></label>
          <input id="op-dias" type="number" min={1} max={DIAS_MAX_CONTRATO} placeholder={String(p.dteFin)} value={diasTxt} disabled={!reales.lista}
            onChange={(e) => {
              setDiasTxt(e.target.value);
              const n = Number(e.target.value);
              // Más de 1 año no se permite: se avisa en rojo y no se cambia la fecha
              const v = Number.isInteger(n) && n >= 1 && n <= DIAS_MAX_CONTRATO ? vencimientoMasCercano(opcionesVence, n) : null;
              if (v && v.fecha !== p.input.vence) elegirVence(v.fecha);
            }} />
        </div>
      </div>

      {avisoVence && <p className="aviso-vence" role="status">⚠ {avisoVence}</p>}
      {Number(diasTxt) > DIAS_MAX_CONTRATO && <p className="down" role="alert" style={{ margin: '6px 12px 0', fontSize: 12 }}>Máximo 1 año ({DIAS_MAX_CONTRATO} días): el vencimiento no se cambió.</p>}
      {reales.error && <p className="muted" style={{ margin: '4px 12px 0', fontSize: 11.5 }}>No llegó la lista de vencimientos reales ({reales.error}); se muestran solo los mensuales.</p>}
      <div className="legs scroll-x">
        <table className="tbl">
          <thead><tr><th>Pata</th><th className="r">Strike</th><th>Vence</th><th className="r" title="Precio medio entre la compra y la venta de la cadena real">Prima</th><th className="r">Δ</th></tr></thead>
          <tbody>
            {p.piernas.map((x, i) => (
              <tr key={i}>
                <td className={x.accion === 'COMPRA' ? 'up' : 'down'}>{x.accion === 'COMPRA' ? 'Compra' : 'Vende'} {x.tipo === 'ACCION' ? `${n0(x.cantidad * p.input.contratos)} acc.` : `${x.cantidad * p.input.contratos} ${x.tipo.toLowerCase()}`}</td>
                <td className="num r">{n2(x.strike)}</td>
                <td className="num muted">{x.tipo === 'ACCION' ? '—' : fechaCorta(x.vence)}</td>
                <td className="num r" title={x.tipo !== 'ACCION' && !x.cotizada ? 'Sin cotización en la cadena: valor calculado, no se puede mandar' : undefined}>
                  {x.tipo === 'ACCION' ? '—' : x.cotizada ? n2(x.prima) : <span className="warn-t">sin cotización</span>}
                </td>
                <td className="num r">{x.delta.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {p.faltanCadenas.length > 0 && <p className="muted" style={{ fontSize: 11.5, margin: '4px 0 0' }}>Cargando la cadena de opciones del {p.faltanCadenas.map(fechaCorta).join(', ')}…</p>}
      </div>

      <div className="metrics">
        <div><span>{neto >= 0 ? 'Crédito neto' : 'Débito neto'}</span><b className={neto >= 0 ? 'up' : 'down'}>{usd(Math.abs(neto))}</b></div>
        <div><span>Acierto · error</span><b><span className="up">{pct(ev.mc.probabilidad)}</span> · <span className="down">{pct(1 - ev.mc.probabilidad)}</span></b></div>
        <div><span>Ganancia máx</span><b className="up">{p.maxGanancia === 'ILIMITADA' ? 'Ilimitada' : usd(p.maxGanancia)}</b></div>
        <div><span>Pérdida máx</span><b className="down">{p.maxPerdida === 'ILIMITADA' ? 'Ilimitada' : usd(Math.abs(p.maxPerdida))}</b></div>
        <div style={{ gridColumn: '1 / -1' }}><span>Breakeven</span><b>{p.breakevens.length ? p.breakevens.map(n2).join(' · ') : '—'}</b></div>
        <div><span>{ev.estrategia === 'wheel' ? 'Colateral' : 'Capital'}</span><b>{colateral > 0 ? usd(colateral) : 'margen'}</b></div>
        <div><span>Compatibilidad</span><b style={{ color }} title={ev.sinCores ? 'Cores apagados: solo reglas y probabilidad' : undefined}>{ev.sinCores ? '—' : ev.compatibilidad.toFixed(1)}</b></div>
        <div><span>Δ neta</span><b>{p.griegas.delta.toFixed(1)}</b></div>
        <div><span>Θ por día</span><b>{usd(p.griegas.theta)}</b></div>
        <div><span>Vega (1 pt)</span><b>{usd(p.griegas.vega)}</b></div>
        <div><span>Γ</span><b>{p.griegas.gamma.toFixed(2)}</b></div>
        {ev.estrategia === 'gamma_scalping' && <div style={{ gridColumn: '1 / -1' }}><span>Cobertura delta-neutral</span><b>{p.accionesCobertura === 0 ? '0 acciones' : `${p.accionesCobertura > 0 ? 'comprar' : 'vender'} ${Math.abs(p.accionesCobertura)} acciones`}</b></div>}
      </div>

      <div className="confirm">
        {ev.vetos.length > 0 && <ul className="vetos">{ev.vetos.map((v) => <li key={v}>{v}</li>)}</ul>}
        {bloqueada && !delRecomendador && <p className="api-msg warn">Con estos cambios la estrategia queda bloqueada por las reglas de seguridad. «Restablecer sugerido» regresa al contrato del recomendador.</p>}
        {bloqueada && delRecomendador && !guardada && (
          <label>
            <input type="checkbox" checked={aceptaAlertas} onChange={(e) => setAceptaAlertas(e.target.checked)} />
            <span>Este es el contrato real del recomendador (precios de la cadena de {nombreBroker()}). Leí las alertas de arriba y quiero guardarlo como borrador; guardar no manda ninguna orden.</span>
          </label>
        )}
        {!cuerpo.ok && <p className="api-msg warn">{cuerpo.motivo}</p>}
        {!sesion && <p className="api-msg warn">Para guardar o mandar la orden primero inicia sesión (botón «Iniciar sesión» arriba a la derecha).</p>}
        {!guardada && (
          <label>
            <input type="checkbox" checked={revisado} onChange={(e) => setRevisado(e.target.checked)} />
            <span>Revisé el contrato: <b>{strikesTxt(ev)}</b>, delta <b className="num">{Math.abs(p.deltaPrincipal).toFixed(2)}</b> y fechas <b className="num">{fechaCorta(p.fechaInicio)} → {fechaCorta(p.fechaFin)}</b>.</span>
          </label>
        )}
        {!guardada && (
          <button type="button" className="buy" disabled={!revisado || !sesion || !cuerpo.ok || bloqueaGuardar || ocupado !== null}
            title={bloqueaGuardar ? (delRecomendador ? 'Marca que leíste las alertas para guardar el contrato del recomendador' : 'Esta estrategia está bloqueada por una regla de seguridad') : undefined}
            onClick={() => cuerpo.ok && correr('guardar', async () => {
              const r = await guardarPosicion(ev.estrategia, cuerpo.body);
              setGuardada(r.id);
              setMsg({ tipo: 'ok', texto: `Guardada como borrador${r.id ? ` (id ${r.id})` : ''}. Todavía no se manda ninguna orden.` });
            })}>
            {ocupado === 'guardar' ? 'Guardando…' : `1. Guardar borrador · ${neto >= 0 ? 'recibir' : 'pagar'} ${usd(Math.abs(neto))}`}
          </button>
        )}
        {guardada && !orden && (
          <div className="api-botones">
            <button type="button" className="buy" disabled={ocupado !== null}
              onClick={() => {
                if (!window.confirm(`¿Mandar la orden de ${nombreEstrategia(ev.estrategia)} ${p.ticker} (${strikesTxt(ev)}) a ${nombreBroker()} PAPER?`)) return;
                correr('ejecutar', async () => {
                  const r = await ejecutarPosicion(ev.estrategia, guardada);
                  const id = idDeOrden(r);
                  setOrden({ id, estado: typeof (r as Record<string, unknown>)?.estado === 'string' ? (r as Record<string, string>).estado : null });
                  setMsg({ tipo: 'ok', texto: `Orden enviada a ${nombreBroker()} paper${id ? ` (orden ${id.slice(0, 8)}…)` : ''}. Solo se llena de 9:30 a 16:00, hora de Nueva York.` });
                });
              }}>
              {ocupado === 'ejecutar' ? 'Enviando…' : `2. Enviar a ${nombreBroker()} paper`}
            </button>
            <button type="button" className="ghost" disabled={ocupado !== null}
              onClick={() => correr('eliminar', async () => {
                await eliminarPosicion(ev.estrategia, guardada);
                setGuardada(null);
                setRevisado(false);
                setAceptaAlertas(false);
                setMsg({ tipo: 'ok', texto: 'Borrador eliminado.' });
              })}>
              {ocupado === 'eliminar' ? 'Eliminando…' : 'Eliminar borrador'}
            </button>
          </div>
        )}
        {orden && (
          <div className="api-botones">
            <a className="ghost" href="#/posiciones" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Ver en Posiciones</a>
            {orden.id && (
              <button type="button" className="ghost" disabled={ocupado !== null}
                onClick={() => {
                  if (!window.confirm(`¿Cancelar la orden en ${nombreBroker()} paper? (solo si todavía no se llena)`)) return;
                  correr('cancelar', async () => {
                    await cancelarOrden(orden.id!);
                    setMsg({ tipo: 'ok', texto: `Orden cancelada en ${nombreBroker()} paper.` });
                    setOrden({ ...orden, id: null });
                  });
                }}>
                {ocupado === 'cancelar' ? 'Cancelando…' : 'Cancelar orden'}
              </button>
            )}
          </div>
        )}
        {msg && <p className={`api-msg ${msg.tipo}`} role="status">{msg.texto}</p>}
        <span className="note">Las órdenes de opciones solo se llenan de 9:30 a 16:00 (Nueva York). Cuenta paper: dinero ficticio.</span>
      </div>
    </aside>
  );
}
