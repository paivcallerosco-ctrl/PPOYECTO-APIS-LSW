// FIC: Tabla "Mejor entrada en los próximos 15 días" del contrato elegido (cálculo en lib/entrada15.ts): QUÉ DÍA de los
// próximos 15 y CON QUÉ STRIKE conviene entrar (lo que pidió el profesor). Cada día compara varios strikes REALES de la
// cadena; la fila de cada día muestra su mejor strike y la mejor combinación de toda la tabla va marcada con ★.
// La fila de HOY usa las primas reales de la cadena; las demás son proyecciones y se marcan así en pantalla.
// FIC: Next-15-days entry table: best (day, strike) combination; today = real chain, later days = projection.
import { useMemo, useState } from 'react';
import type { Analisis, EventoCalendario, PlanInput, StrategyId } from '../types/screener';
import { precalcular } from '../lib/cores';
import { DIAS_VENTANA, STRIKES_POR_DIA, evaluarDiaYStrike, strikesCandidatos, type CandidatoStrike, type FilaEntrada } from '../lib/entrada15';
import { fechaCorta } from '../lib/dates';
import { n2, pct, usdSigno } from '../lib/format';

const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fechaTxt = (f: FilaEntrada) => `${DIA[new Date(`${f.fecha}T12:00:00Z`).getUTCDay()]} ${fechaCorta(f.fecha)}${f.real ? ' (hoy)' : ''}`;

interface Props {
  a: Analisis;
  estrategia: StrategyId;
  /** Contrato que se está viendo (el del recomendador + lo que el usuario cambió en el panel) */
  override: Partial<PlanInput>;
  calendario: EventoCalendario[];
  /** Precio esperado de la acción por fecha (camino central de la proyección de velas); null = precio de hoy */
  precios?: Record<string, number> | null;
  /** Poner ese strike en el contrato del panel */
  onUsarStrike?: (strike: number) => void;
  /** Strike alrededor del cual se comparan (el del recomendador): fijo, para que la lista no cambie al usar otro strike */
  strikeCentro?: number | null;
}

export default function ProximosDias({ a, estrategia, override, calendario, precios, onUsarStrike, strikeCentro }: Props) {
  const [verTodos, setVerTodos] = useState(false);
  const clave = JSON.stringify(override);
  const r = useMemo(() => {
    const base = precalcular(a, estrategia, override);
    const cadena = a.cadenas[base.plan.input.vence] ?? [];
    // Cada strike se arma igual que el contrato (construirPlan con la cadena real) y trae sus vetos de los cores
    const candidatos: CandidatoStrike[] = strikesCandidatos(base.plan, cadena, undefined, strikeCentro ?? base.plan.strikePrincipal).flatMap((k) => {
      const pre = k === base.plan.strikePrincipal ? base : precalcular(a, estrategia, { ...override, strikePrincipal: k });
      const principal = pre.plan.piernas.find((p) => p.tipo !== 'ACCION' && p.strike === k);
      // Solo strikes que de verdad están en la cadena con precio (no inventados con Black-Scholes)
      return pre.plan.strikePrincipal === k && principal?.cotizada ? [{ strike: k, plan: pre.plan, vetos: pre.vetos }] : [];
    });
    if (!candidatos.some((c) => c.strike === base.plan.strikePrincipal)) candidatos.push({ strike: base.plan.strikePrincipal, plan: base.plan, vetos: base.vetos });
    candidatos.sort((x, y) => x.strike - y.strike);
    return { plan: base.plan, ...evaluarDiaYStrike(candidatos, calendario, { precios }) };
  }, [a, estrategia, clave, calendario, precios, strikeCentro]); // eslint-disable-line react-hooks/exhaustive-deps

  const { plan, dias, mejor, strikes } = r;
  const conProyeccion = dias.some((d) => d.spotProyectado);
  const actual = plan.strikePrincipal;
  const etiquetaPata = { wheel: 'put vendido', pmcc: 'call corta', ratio_backspread: 'pata ×2 (K2)', gamma_scalping: 'straddle (call y put)' }[estrategia];

  return (
    <section className="panel proximos" aria-label={`Mejor entrada en los próximos ${DIAS_VENTANA} días`}>
      <div className="panel-h">
        <h2>Mejor entrada en los próximos {DIAS_VENTANA} días: qué día y con qué strike</h2><span className="sp" />
        <span className="muted" style={{ fontSize: 12 }}>{plan.ticker} · vence {fechaCorta(plan.fechaFin)} · {strikes.length} strikes reales de la {etiquetaPata}</span>
      </div>
      <p className="muted proximos-nota">
        Cada día se comparan {strikes.length < STRIKES_POR_DIA ? `${strikes.length} strikes (los que tiene la cadena con precio)` : `${STRIKES_POR_DIA} strikes reales`} de la cadena
        ({strikes.map(n2).join(' · ')}) con el mismo vencimiento. <b>Hoy</b> usa las primas <b>reales</b>. Los demás días son <b className="proy">proyección</b>:
        {conProyeccion
          ? <> el precio de la acción es el <b>camino central de la proyección de velas</b> (el modelo que menos se equivocó en esta empresa)</>
          : <> mismo precio de la acción que hoy ({n2(plan.spot)})</>} y la misma IV real de cada strike; la prima se recalcula con Black-Scholes.
        La probabilidad y el valor esperado salen de Monte Carlo hasta el vencimiento. Los strikes que rompen una regla de seguridad (veto) se
        muestran pero no compiten. No es un pronóstico del precio.
      </p>
      {!dias.length
        ? <p className="muted" style={{ margin: '0 12px 12px', fontSize: 12.5 }}>El contrato vence en menos de una semana: no hay días de entrada que evaluar.</p>
        : (
          <>
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr>
                  <th>Entrada</th><th>Dato</th><th className="r">Días al vencer</th><th className="r">Precio acción</th><th className="r">Mejor strike</th>
                  <th className="r">Prima</th><th className="r">Neto por estructura</th><th className="r">Prob. de ganar</th><th className="r">Valor esperado</th>
                  <th>Otros strikes ese día (prob · valor esperado)</th><th>Eventos antes de vencer</th>
                </tr></thead>
                <tbody>
                  {dias.map((d) => {
                    const m = d.mejor;
                    const esMejor = !!m && m === mejor;
                    return (
                      <tr key={d.fecha} className={esMejor ? 'mejor-fila' : undefined} aria-current={esMejor ? 'true' : undefined}>
                        <td className="num">{esMejor ? '★ ' : ''}{fechaTxt(d.filas[0])}</td>
                        <td>{d.real ? <span className="tag ok">Real</span> : <span className="tag proy">Proyección</span>}</td>
                        <td className="num r">{d.dte}</td>
                        <td className="num r">{n2(d.spot)}</td>
                        {m
                          ? <>
                              <td className="num r"><b>{n2(m.strike)}</b>{m.strikeSecundario != null ? ` / ${n2(m.strikeSecundario)}` : ''}{m.strike === actual ? <span className="muted"> (contrato)</span> : ''}</td>
                              <td className="num r">{n2(m.prima)}</td>
                              <td className={`num r ${m.neto >= 0 ? 'up' : 'down'}`}>{usdSigno(m.neto)}</td>
                              <td className="num r">{pct(m.probabilidad)}</td>
                              <td className={`num r ${m.valorEsperado >= 0 ? 'up' : 'down'}`}>{usdSigno(m.valorEsperado)}</td>
                            </>
                          : <td className="down" colSpan={5}>Todos los strikes de ese día rompen una regla de seguridad (veto).</td>}
                        <td className="muted" style={{ fontSize: 11.5 }}>
                          {d.filas.filter((f) => f !== m).map((f) => (
                            <span key={f.strike} style={{ marginRight: 8, whiteSpace: 'nowrap' }} title={f.vetos.join(' · ') || undefined}>
                              {n2(f.strike)}: {f.vetos.length ? 'veto' : `${pct(f.probabilidad, 0)} · ${usdSigno(f.valorEsperado)}`}
                            </span>
                          ))}
                        </td>
                        <td className="muted" style={{ fontSize: 11.5 }}>{(m ?? d.filas[0]).eventos.join(' · ') || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <details className="proy-tabla" open={verTodos} onToggle={(e) => setVerTodos((e.target as HTMLDetailsElement).open)}>
              <summary>Ver todas las combinaciones ({dias.length} días × {strikes.length} strikes)</summary>
              <div className="scroll-x">
                <table className="tbl">
                  <thead><tr><th>Entrada</th>{strikes.map((k) => <th key={k} className="r">Strike {n2(k)}{k === actual ? ' (contrato)' : ''}</th>)}</tr></thead>
                  <tbody>
                    {dias.map((d) => (
                      <tr key={d.fecha}>
                        <td className="num">{fechaTxt(d.filas[0])}</td>
                        {strikes.map((k) => {
                          const f = d.filas.find((x) => x.strike === k);
                          if (!f) return <td key={k} className="muted r">—</td>;
                          return (
                            <td key={k} className={`num r ${f === mejor ? 'up' : ''}`} title={f.vetos.join(' · ') || undefined} style={f === d.mejor ? { fontWeight: 600 } : undefined}>
                              {f.vetos.length ? 'veto' : `${pct(f.probabilidad, 0)} · ${usdSigno(f.valorEsperado)}`}{f === mejor ? ' ★' : ''}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      {mejor
        ? (
          <p className="proximos-mejor">
            ★ Mejor combinación: entrar el <b>{fechaTxt(mejor)}</b> con strike <b>{n2(mejor.strike)}</b>
            {mejor.strikeSecundario != null ? ` / ${n2(mejor.strikeSecundario)}` : ''} · probabilidad {pct(mejor.probabilidad)} · valor esperado {usdSigno(mejor.valorEsperado)}
            {mejor.real ? '' : ' (proyección: confirma el precio y la prima reales ese día antes de entrar)'}.
            {onUsarStrike && mejor.strike !== actual && (
              <> <button type="button" className="ghost" style={{ marginLeft: 8 }} onClick={() => onUsarStrike(mejor.strike)}>Usar strike {n2(mejor.strike)} en el contrato</button></>
            )}
          </p>
        )
        : dias.length > 0 && <p className="proximos-mejor down">Ninguna combinación de día y strike pasa las reglas de seguridad (vetos) de esta estrategia.</p>}
    </section>
  );
}
