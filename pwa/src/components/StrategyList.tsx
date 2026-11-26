// FIC: LA tabla de estrategias (una sola) en sus 3 modos: Libre, Por estrategia y Por empresa.
// Cada fila trae el contrato que eligió el recomendador del backend (strikes y vencimientos) y la calificación de la
// pantalla (compatibilidad de los cores, incluida la historia de 2 años) calculada sobre ESE mismo contrato.
// Al hacer clic en una fila se precarga el panel operativo y se dibuja la operación en la gráfica.
// FIC: The single strategy table (3 modes): backend recommender contract + screen score on the same contract.
import type { Evaluacion, Modo, StrategyId } from '../types/screener';
import type { FilaRecomendada } from '../lib/recomendador';
import { ESTRATEGIAS, colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { n2, pct, usd } from '../lib/format';
import { aciertoBacktest, aciertoMonteCarlo } from '../lib/acierto';
import { AYUDA_CONTRATO, contratoEnPalabras, patasEnPalabras } from '../lib/contrato';

/** Barra dividida: verde = acierto, roja = error. */
export const BarraAcierto = ({ acierto, ancho = 70 }: { acierto: number; ancho?: number }) => (
  <span className="split" style={{ width: ancho }} aria-hidden="true"><b style={{ width: `${Math.round(acierto * 100)}%` }} /></span>
);

const AYUDA_ACIERTO = 'Simulación: de 4,000 caminos posibles del precio de aquí al vencimiento (Monte Carlo con la IV real), cuántos terminan ganando (acierto, verde) y cuántos perdiendo (error, rojo). Histórico: la misma operación probada en los precios reales del pasado, en cuántas veces habría ganado y en cuántas perdido.';

/** Fila ya evaluada: ev = null mientras se cargan los datos de la empresa. */
export interface FilaTabla { fila: FilaRecomendada; ev: Evaluacion | null; error?: string | null }
export interface Grupo { titulo: string | null; color?: string; filas: FilaTabla[] }

interface Props {
  modo: Modo;
  onModo: (m: Modo) => void;
  estrategia: StrategyId;
  onEstrategia: (e: StrategyId) => void;
  ticker: string;
  grupos: Grupo[];
  descartadas: FilaRecomendada[];
  seleccion: { ticker: string; estrategia: StrategyId };
  onElegir: (f: FilaTabla) => void;
  onActualizar: () => void;
  /** Avance o problemas de carga. */
  aviso?: string | null;
  cargando: boolean;
}

const ESTADO: Record<Evaluacion['estado'], string> = { OPERABLE: 'OPERABLE', VIGILAR: 'VIGILAR', NO_RECOMENDADA: 'NO RECOM.', BLOQUEADA: 'BLOQUEADA' };

/** El contrato en palabras ("Compra call 87.5 (vence 17 dic 2027) · Vende call 105 (vence 18 dic)"). */
export const strikesTxt = (ev: Evaluacion) => contratoEnPalabras(ev.plan);

export default function StrategyList({ modo, onModo, estrategia, onEstrategia, ticker, grupos, descartadas, seleccion, onElegir, onActualizar, aviso, cargando }: Props) {
  const porEmpresa = modo === 'EMPRESA';
  const total = grupos.reduce((s, g) => s + g.filas.length, 0);
  // Conteo por estado de las filas ya calificadas (se ve en el encabezado para ubicar rápido las operables)
  const conteo = { OPERABLE: 0, VIGILAR: 0, NO_RECOMENDADA: 0, BLOQUEADA: 0 };
  for (const g of grupos) for (const f of g.filas) if (f.ev) conteo[f.ev.estado] += 1;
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
          {modo === 'LIBRE' ? 'Las mejores empresas de cada estrategia' : modo === 'ESTRATEGIA' ? 'Qué empresas convienen para esta estrategia' : `Qué estrategia le conviene a ${ticker}`}
        </span>
        <span className="conteo-estados num" aria-label="Filas por estado">
          <span className="estado OPERABLE">{conteo.OPERABLE} operable{conteo.OPERABLE === 1 ? '' : 's'}</span>
          {' · '}<span className="estado VIGILAR">{conteo.VIGILAR} vigilar</span>
          {' · '}<span className="estado NO_RECOMENDADA">{conteo.NO_RECOMENDADA} no recom.</span>
          {conteo.BLOQUEADA > 0 && <>{' · '}<span className="estado BLOQUEADA">{conteo.BLOQUEADA} bloqueada{conteo.BLOQUEADA === 1 ? '' : 's'}</span></>}
        </span>
        <button type="button" className="ghost" onClick={onActualizar} disabled={cargando}>Actualizar</button>
      </div>
      <p className="muted" style={{ margin: '0 12px 6px', fontSize: 12 }}>
        El contrato de cada fila lo elige el recomendador de cada estrategia; la calificación junta los cores de abajo (incluida la historia de 2 años) sobre ese mismo contrato.
      </p>
      {aviso && <p className="muted" role="status" style={{ margin: '0 12px 6px', fontSize: 12 }}>{aviso}</p>}
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>{porEmpresa ? 'Estrategia' : 'Empresa'}</th>
              <th>Calificación</th>
              <th className="r" title={AYUDA_ACIERTO}>Acierto · error <span className="info" role="img" tabIndex={0} aria-label={AYUDA_ACIERTO}>ⓘ</span></th>
              <th className="r">Δ</th>
              <th title={AYUDA_CONTRATO}>Contrato <span className="info" role="img" tabIndex={0} aria-label={AYUDA_CONTRATO}>ⓘ</span></th>
              <th className="r">Dinero</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {!total && !cargando && <tr><td colSpan={8} className="muted">El recomendador no encontró contratos válidos {porEmpresa ? `para ${ticker}` : 'en este modo'}. Abajo están los motivos.</td></tr>}
            {!total && cargando && <tr><td colSpan={8} className="muted">Buscando contratos con el recomendador… (la primera vez puede tardar unos segundos)</td></tr>}
            {grupos.map((g, gi) => [
              g.titulo && g.filas.length > 0 && (
                <tr className="grp" key={`g${gi}`}><td colSpan={8}><span className="dot" style={{ background: g.color, marginRight: 7 }} />{g.titulo}</td></tr>
              ),
              ...g.filas.map((f, i) => {
                const { fila, ev } = f;
                const sel = seleccion.ticker === fila.ticker && seleccion.estrategia === fila.estrategia;
                const color = colorEstrategia(fila.estrategia);
                const nombre = porEmpresa
                  ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, color: 'var(--text-strong)' }}><span className="dot" style={{ background: color }} />{nombreEstrategia(fila.estrategia)}</span>
                  : <span><b className="num" style={{ color: 'var(--text-strong)' }}>{fila.ticker}</b>{ev && <span className="num muted"> {n2(ev.plan.spot)}</span>}</span>;
                if (!ev) {
                  return (
                    <tr key={`${fila.ticker}${fila.estrategia}`} title={fila.motivo}>
                      <td className="num dim">{i + 1}</td>
                      <td>{nombre}</td>
                      <td colSpan={6} className="muted">{f.error ? `Sin datos de la empresa: ${f.error}` : 'Calculando con los datos de la empresa…'}</td>
                    </tr>
                  );
                }
                const neto = ev.plan.netoPorContrato * ev.plan.input.contratos;
                return (
                  <tr key={`${fila.ticker}${fila.estrategia}`} className={`click ${sel ? 'sel' : ''}`} onClick={() => onElegir(f)} title={[fila.motivo, ...ev.vetos].filter(Boolean).join(' ')}>
                    <td className="num dim">{i + 1}</td>
                    <td>{nombre}<span className="sub-v">{ev.plan.variante}</span></td>
                    <td className="num">
                      <b style={{ color: 'var(--text-strong)', fontWeight: 600 }}>{ev.sinCores ? '—' : ev.compatibilidad.toFixed(1)}</b>
                      <span className="bar"><b style={{ width: `${ev.compatibilidad}%`, background: color }} /></span>
                    </td>
                    <td className="num r" title={(() => { const b = aciertoBacktest(ev.backtest); return `Monte Carlo: ${ev.mc.ganadoras.toLocaleString('en-US')} de ${ev.mc.trayectorias.toLocaleString('en-US')} caminos ganan.${b ? ` Backtest: ${b.ganadoras} de ${b.total} veces (${pct(b.acierto, 0)} acierto · ${pct(b.error, 0)} error).` : ''}`; })()}>
                      <span className="muted" style={{ fontSize: 11 }}>Simulación: </span><span className="up">{pct(aciertoMonteCarlo(ev.mc).acierto, 0)}</span> · <span className="down">{pct(aciertoMonteCarlo(ev.mc).error, 0)}</span>
                      <BarraAcierto acierto={ev.mc.probabilidad} ancho={60} />
                      {(() => { const b = aciertoBacktest(ev.backtest); return b ? <span className="sub-v">Histórico: <span className="up">{pct(b.acierto, 0)}</span> · <span className="down">{pct(b.error, 0)}</span></span> : null; })()}
                    </td>
                    <td className="num r">{Math.abs(ev.plan.deltaPrincipal).toFixed(2)}</td>
                    <td className="contrato">{patasEnPalabras(ev.plan).map((t) => <span key={t} style={{ display: 'block', whiteSpace: 'nowrap' }}>{t}</span>)}{!ev.plan.cotizado && <span className="warn-t"> · {ev.plan.faltanCadenas.length ? 'cargando precios…' : 'sin cotización'}</span>}</td>
                    <td className={`num r ${neto >= 0 ? 'up' : 'down'}`}>{neto >= 0 ? 'crédito' : 'débito'} {usd(Math.abs(neto))}</td>
                    <td><span className={`estado ${ev.estado}`}>{ESTADO[ev.estado]}</span></td>
                  </tr>
                );
              }),
            ])}
          </tbody>
        </table>
      </div>
      {descartadas.length > 0 && (
        <details className="mini" style={{ margin: '6px 12px 10px' }}>
          <summary className="muted">Por qué no salen las demás ({descartadas.length})</summary>
          <ul className="vetos" style={{ marginTop: 6 }}>
            {descartadas.map((d) => <li key={`${d.estrategia}${d.ticker}`}><b>{d.ticker}</b> · {nombreEstrategia(d.estrategia)}: {d.motivo}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
