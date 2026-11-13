// FIC: Panel operativo: se precarga (delta, strike, fechas de inicio y fin) al elegir una recomendación; el usuario
// puede ajustar, revisa la orden y la confirma con "Iniciar operación". Nunca se ejecuta sin esa confirmación.
// FIC: Order panel prefilled from the selected recommendation; editable; execution only after explicit confirmation.
import { useState } from 'react';
import type { Evaluacion, PlanInput } from '../types/screener';
import { colorEstrategia, ESTRATEGIAS, nombreEstrategia } from '../lib/strategies';
import { diasEntre, fechaCorta, fechaLarga, vencimientos } from '../lib/dates';
import { pasoStrike } from '../lib/quant';
import { n0, n2, pct, usd } from '../lib/format';
import { strikesTxt } from './StrategyList';

interface Props {
  ev: Evaluacion;
  onCambiar: (o: Partial<PlanInput>) => void;
  onRestablecer: () => void;
  editado: boolean;
  animar: boolean;
}

const ETIQ: Record<string, [string, string?]> = {
  pmcc: ['Strike call corta', 'Strike LEAPS'],
  wheel: ['Strike put vendida'],
  ratio_backspread: ['Strike K2 (×2)', 'Strike K1'],
  gamma_scalping: ['Strike ATM (straddle)'],
};

const occ = (ticker: string, vence: string, tipo: string, strike: number) =>
  `${ticker}${vence.slice(2).replace(/-/g, '')}${tipo[0]}${String(Math.round(strike * 1000)).padStart(8, '0')}`;

export default function OperationPanel({ ev, onCambiar, onRestablecer, editado, animar }: Props) {
  const [revisado, setRevisado] = useState(false);
  const [enviada, setEnviada] = useState<{ id: string; hora: string } | null>(null);
  const p = ev.plan;
  const color = colorEstrategia(ev.estrategia);
  const { mensuales } = vencimientos(p.hoy);
  const paso = pasoStrike(p.spot);
  const opciones = p.piernas.filter((x) => x.tipo !== 'ACCION');
  const endpoint = ESTRATEGIAS.find((e) => e.id === ev.estrategia)!.endpoint;
  const neto = p.netoPorContrato * p.input.contratos;
  const colateral = ev.estrategia === 'wheel' ? p.strikePrincipal * 100 * p.input.contratos : Math.max(0, -neto);

  const orden = {
    order_class: 'mleg',
    qty: String(p.input.contratos),
    type: 'limit',
    limit_price: n2(Math.abs(p.netoPorContrato / 100)),
    time_in_force: 'day',
    legs: opciones.map((x) => ({
      symbol: occ(p.ticker, x.vence, x.tipo, x.strike),
      side: x.accion === 'COMPRA' ? 'buy' : 'sell',
      ratio_qty: String(x.cantidad),
      position_intent: x.accion === 'COMPRA' ? 'buy_to_open' : 'sell_to_open',
    })),
  };

  const cambiar = (o: Partial<PlanInput>) => { setRevisado(false); setEnviada(null); onCambiar(o); };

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
          <input id="op-n" type="number" min={1} max={50} value={p.input.contratos} onChange={(e) => cambiar({ contratos: Math.max(1, Number(e.target.value) || 1) })} />
        </div>
        <div className="field">
          <label htmlFor="op-ini">Fecha de inicio <em>entrada</em></label>
          <input id="op-ini" type="date" value={p.fechaInicio} max={p.fechaFin} onChange={(e) => e.target.value && cambiar({ fechaInicio: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="op-fin">Fecha de fin <em>{p.dteFin} días</em></label>
          <select id="op-fin" value={p.input.vence} onChange={(e) => cambiar({ vence: e.target.value })}>
            {mensuales.map((v) => <option key={v} value={v}>{fechaLarga(v)} · {diasEntre(p.fechaInicio, v)} d</option>)}
          </select>
        </div>
      </div>

      <div className="legs scroll-x">
        <table className="tbl">
          <thead><tr><th>Pata</th><th className="r">Strike</th><th>Vence</th><th className="r">Prima</th><th className="r">Δ</th></tr></thead>
          <tbody>
            {p.piernas.map((x, i) => (
              <tr key={i}>
                <td className={x.accion === 'COMPRA' ? 'up' : 'down'}>{x.accion === 'COMPRA' ? 'Compra' : 'Vende'} {x.tipo === 'ACCION' ? `${n0(x.cantidad * p.input.contratos)} acc.` : `${x.cantidad * p.input.contratos} ${x.tipo.toLowerCase()}`}</td>
                <td className="num r">{n2(x.strike)}</td>
                <td className="num muted">{x.tipo === 'ACCION' ? '—' : fechaCorta(x.vence)}</td>
                <td className="num r">{x.tipo === 'ACCION' ? '—' : n2(x.prima)}</td>
                <td className="num r">{x.delta.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="metrics">
        <div><span>{neto >= 0 ? 'Crédito neto' : 'Débito neto'}</span><b className={neto >= 0 ? 'up' : 'down'}>{usd(Math.abs(neto))}</b></div>
        <div><span>Prob. ganancia</span><b className={ev.mc.probabilidad >= 0.5 ? 'up' : 'down'}>{pct(ev.mc.probabilidad)}</b></div>
        <div><span>Ganancia máx</span><b className="up">{p.maxGanancia === 'ILIMITADA' ? 'Ilimitada' : usd(p.maxGanancia)}</b></div>
        <div><span>Pérdida máx</span><b className="down">{p.maxPerdida === 'ILIMITADA' ? 'Ilimitada' : usd(Math.abs(p.maxPerdida))}</b></div>
        <div style={{ gridColumn: '1 / -1' }}><span>Breakeven</span><b>{p.breakevens.length ? p.breakevens.map(n2).join(' · ') : '—'}</b></div>
        <div><span>{ev.estrategia === 'wheel' ? 'Colateral' : 'Capital'}</span><b>{colateral > 0 ? usd(colateral) : 'margen'}</b></div>
        <div><span>Compatibilidad</span><b style={{ color }}>{ev.compatibilidad.toFixed(1)}</b></div>
        <div><span>Δ neta</span><b>{p.griegas.delta.toFixed(1)}</b></div>
        <div><span>Θ por día</span><b>{usd(p.griegas.theta)}</b></div>
        <div><span>Vega (1 pt)</span><b>{usd(p.griegas.vega)}</b></div>
        <div><span>Γ</span><b>{p.griegas.gamma.toFixed(2)}</b></div>
        {ev.estrategia === 'gamma_scalping' && <div style={{ gridColumn: '1 / -1' }}><span>Cobertura delta-neutral</span><b>{p.accionesCobertura === 0 ? '0 acciones' : `${p.accionesCobertura > 0 ? 'comprar' : 'vender'} ${Math.abs(p.accionesCobertura)} acciones`}</b></div>}
      </div>

      <div className="confirm">
        {ev.vetos.length > 0 && <ul className="vetos">{ev.vetos.map((v) => <li key={v}>{v}</li>)}</ul>}
        <label>
          <input type="checkbox" checked={revisado} onChange={(e) => setRevisado(e.target.checked)} />
          <span>Revisé strike <b className="num">{strikesTxt(ev)}</b>, delta <b className="num">{Math.abs(p.deltaPrincipal).toFixed(2)}</b> y fechas <b className="num">{fechaCorta(p.fechaInicio)} → {fechaCorta(p.fechaFin)}</b>.</span>
        </label>
        <button type="button" className="buy" disabled={!revisado || ev.estado === 'BLOQUEADA'}
          onClick={() => setEnviada({ id: `DEMO-${p.ticker}-${Date.now().toString(36).toUpperCase()}`, hora: new Date().toLocaleTimeString('es-MX') })}>
          Simular operación (demo) · {neto >= 0 ? 'recibir' : 'pagar'} {usd(Math.abs(neto))}
        </button>
        {enviada && (
          <div className="result">
            Simulación (NO se mandó ninguna orden) · <span className="num">{enviada.id}</span> · {enviada.hora}. Para operar de verdad usa «Recomendaciones reales».
          </div>
        )}
        <span className="note">Con el backend: <code>POST {endpoint}</code> → <code>POST {endpoint}/:id/ejecutar</code>. Las órdenes de opciones solo se llenan de 9:30 a 16:00 (Nueva York).</span>
        <details className="mini">
          <summary>Ver orden multi-pierna (JSON)</summary>
          <pre className="json">{JSON.stringify(orden, null, 2)}</pre>
        </details>
      </div>
    </aside>
  );
}
