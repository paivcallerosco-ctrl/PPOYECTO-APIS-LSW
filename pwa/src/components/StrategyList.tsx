// FIC: Lista de estrategias recomendadas en los 3 modos (Libre / Por estrategia / Por empresa) en UNA sola pantalla.
// Al hacer clic en una fila se precarga el panel operativo y se dibuja la operación en la gráfica.
// FIC: Recommended strategies in 3 modes on one screen; clicking a row prefills the order panel and chart.
import type { Evaluacion, Modo, StrategyId } from '../types/screener';
import { ESTRATEGIAS, colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { fechaCorta } from '../lib/dates';
import { n2, pct } from '../lib/format';

export interface Grupo { titulo: string | null; color?: string; filas: Evaluacion[] }

interface Props {
  modo: Modo;
  onModo: (m: Modo) => void;
  estrategia: StrategyId;
  onEstrategia: (e: StrategyId) => void;
  ticker: string;
  grupos: Grupo[];
  seleccion: { ticker: string; estrategia: StrategyId };
  onElegir: (ev: Evaluacion) => void;
}

const ESTADO: Record<Evaluacion['estado'], string> = { OPERABLE: 'OPERABLE', VIGILAR: 'VIGILAR', NO_RECOMENDADA: 'NO RECOM.', BLOQUEADA: 'BLOQUEADA' };

export const strikesTxt = (ev: Evaluacion) =>
  ev.plan.piernas.filter((p) => p.tipo !== 'ACCION').map((p) => `${p.accion === 'COMPRA' ? '+' : '−'}${p.cantidad > 1 ? p.cantidad : ''}${p.tipo[0]} ${p.strike % 1 ? p.strike.toFixed(1) : p.strike}`).join('  ');

export default function StrategyList({ modo, onModo, estrategia, onEstrategia, ticker, grupos, seleccion, onElegir }: Props) {
  const porEmpresa = modo === 'EMPRESA';
  return (
    <section className="panel" aria-label="Estrategias recomendadas">
      <div className="panel-h" style={{ flexWrap: 'wrap' }}>
        <h2>Estrategias recomendadas</h2>
        <div className="seg" role="radiogroup" aria-label="Modo">
          {(['LIBRE', 'ESTRATEGIA', 'EMPRESA'] as Modo[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} className={modo === m ? 'on' : ''} onClick={() => onModo(m)}>
              {m === 'LIBRE' ? 'Libre' : m === 'ESTRATEGIA' ? 'Por estrategia' : 'Por empresa'}
            </button>
          ))}
        </div>
        <span className="sp" />
        {modo === 'ESTRATEGIA' && (
          <label className="ctl muted" style={{ fontSize: 12 }}>Estrategia
            <select value={estrategia} onChange={(e) => onEstrategia(e.target.value as StrategyId)}>
              {ESTRATEGIAS.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
          </label>
        )}
        <span className="muted" style={{ fontSize: 12 }}>
          {modo === 'LIBRE' ? 'Mejores 3 empresas de cada estrategia' : modo === 'ESTRATEGIA' ? 'Qué empresas convienen para esta estrategia' : `Qué estrategia le conviene a ${ticker}`}
        </span>
      </div>
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>{porEmpresa ? 'Estrategia' : 'Empresa'}</th>
              <th>Compatibilidad</th>
              <th className="r">Prob.</th>
              <th className="r">Δ</th>
              <th>Strikes</th>
              <th>Inicio → Fin</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g, gi) => [
              g.titulo && (
                <tr className="grp" key={`g${gi}`}><td colSpan={8}><span className="dot" style={{ background: g.color, marginRight: 7 }} />{g.titulo}</td></tr>
              ),
              ...g.filas.map((ev, i) => {
                const sel = seleccion.ticker === ev.ticker && seleccion.estrategia === ev.estrategia;
                const color = colorEstrategia(ev.estrategia);
                return (
                  <tr key={`${ev.ticker}${ev.estrategia}`} className={`click ${sel ? 'sel' : ''}`} onClick={() => onElegir(ev)} title={ev.vetos.join(' ') || 'Clic para precargar el panel operativo'}>
                    <td className="num dim">{i + 1}</td>
                    <td>
                      {porEmpresa
                        ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, color: 'var(--text-strong)' }}><span className="dot" style={{ background: color }} />{nombreEstrategia(ev.estrategia)}</span>
                        : <span><b className="num" style={{ color: 'var(--text-strong)' }}>{ev.ticker}</b> <span className="num muted">{n2(ev.plan.spot)}</span></span>}
                      <span className="sub-v">{ev.plan.variante}</span>
                    </td>
                    <td className="num">
                      <b style={{ color: 'var(--text-strong)', fontWeight: 600 }}>{ev.compatibilidad.toFixed(1)}</b>
                      <span className="bar"><b style={{ width: `${ev.compatibilidad}%`, background: color }} /></span>
                    </td>
                    <td className={`num r ${ev.mc.probabilidad >= 0.5 ? 'up' : 'down'}`}>{pct(ev.mc.probabilidad)}</td>
                    <td className="num r">{Math.abs(ev.plan.deltaPrincipal).toFixed(2)}</td>
                    <td className="num">{strikesTxt(ev)}</td>
                    <td className="num muted">{fechaCorta(ev.plan.fechaInicio)} → {fechaCorta(ev.plan.fechaFin)}</td>
                    <td><span className={`estado ${ev.estado}`}>{ESTADO[ev.estado]}</span></td>
                  </tr>
                );
              }),
            ])}
          </tbody>
        </table>
      </div>
    </section>
  );
}
