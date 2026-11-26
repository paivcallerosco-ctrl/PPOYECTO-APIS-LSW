// FIC: Desglose transparente: por qué sale X de compatibilidad y Y% de probabilidad. Cada core muestra su
// calificación, su importancia, los puntos que suma y la razón. Los textos van en español sencillo; la fórmula de
// cada cosa queda en el ⓘ (se ve al pasar el mouse o al enfocarlo con el teclado).
// FIC: Transparent breakdown in plain Spanish; formulas live in an accessible ⓘ tooltip.
import type { CoreConfig, Evaluacion } from '../types/screener';
import { CORES } from '../lib/cores';
import { colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { n0, pct, usdSigno } from '../lib/format';
import { aciertoBacktest, aciertoMonteCarlo } from '../lib/acierto';
import { BarraAcierto } from './StrategyList';

interface Props { ev: Evaluacion; config: Record<string, CoreConfig> }

/** ⓘ accesible: title para el mouse y aria-label para lectores de pantalla; tabIndex para llegar con el teclado. */
const Info = ({ texto }: { texto: string }) => (
  <span className="info" role="img" tabIndex={0} title={texto} aria-label={`Cómo se calcula: ${texto}`}>ⓘ</span>
);

/** Frase sencilla para el porcentaje de acierto del backtest. */
const frecuencia = (x: number) =>
  x < 0.15 ? 'casi nunca' : x < 0.4 ? 'pocas veces' : x < 0.6 ? 'cerca de la mitad de las veces' : x < 0.85 ? 'la mayoría de las veces' : 'casi siempre';

/** Veredicto en una oración, según qué condición se cumplió y cuál no. */
const veredicto = (ev: Evaluacion): string => {
  const c = ev.compatibilidad.toFixed(1);
  const p = pct(ev.mc.probabilidad);
  // Cores apagados: no hay compatibilidad; solo reglas de seguridad y probabilidad
  if (ev.sinCores && ev.estado !== 'BLOQUEADA') {
    return ev.estado === 'OPERABLE'
      ? `Cores apagados: se califica solo con las reglas de la estrategia (no hay veto) y la probabilidad de ganar, que es ${p} (pedimos al menos 50%).`
      : `Cores apagados: no hay veto, pero la probabilidad de ganar (${p}) es menor a 50%. Vale la pena seguirla.`;
  }
  const compatOk = ev.compatibilidad >= 62;
  const probOk = ev.mc.probabilidad >= 0.5;
  switch (ev.estado) {
    case 'OPERABLE':
      return `Se puede considerar: encaja bien con la empresa hoy (compatibilidad ${c}, pedimos 62) y la probabilidad de ganar es ${p} (pedimos al menos 50%).`;
    case 'VIGILAR':
      if (!compatOk && !probOk) return `Todavía no conviene entrar: la compatibilidad (${c}) está por debajo de lo que pedimos (62) y la probabilidad de ganar (${p}) es menor a 50%. Vale la pena seguirla.`;
      if (!compatOk) return `Todavía no conviene entrar: la compatibilidad (${c}) está un poco por debajo de lo que pedimos (62), aunque la probabilidad de ganar (${p}) sí alcanza. Vale la pena seguirla.`;
      return `Todavía no conviene entrar: encaja bien (compatibilidad ${c}), pero la probabilidad de ganar (${p}) es menor a 50%. Vale la pena seguirla.`;
    case 'NO_RECOMENDADA':
      return `No conviene: la compatibilidad (${c}) es baja; pedimos 62 y no llega ni a 50${probOk ? '' : `, y la probabilidad de ganar es de solo ${p}`}.`;
    default:
      return 'No se recomienda: hay una regla de seguridad que la descarta.';
  }
};

export default function ScoreBreakdown({ ev, config }: Props) {
  const color = colorEstrategia(ev.estrategia);
  const filas = CORES.map((c) => {
    const p = ev.puntajes.find((x) => x.id === c.id)!;
    const cfg = config[c.id];
    const activo = cfg.activo && cfg.peso > 0 && !p.sinDatos;
    return { c, p, activo, peso: cfg.peso, aporte: activo ? (cfg.peso * p.sub) / ev.sumaPesos : 0 };
  });
  const top = [...filas].filter((f) => f.activo).sort((a, b) => b.aporte - a.aporte).slice(0, 3);
  const ivTxt = `IV ${pct(ev.plan.iv)}`;
  const mcFormula = `S_T = S·e^((r−σ²/2)T + σ√T·Z), con σ = ${ivTxt}, r = 5%, T = ${ev.plan.dteFin}/365 y Z al azar (normal). Gana si el P/L al vencimiento es mayor a 0.`;
  const btFormula = `Se aplicó la misma estructura a ${ev.backtest.operaciones} ventanas de ${ev.backtest.diasHabiles} días hábiles de las velas reales (una cada 3 días), con las primas de hoy.`;
  const pl = ev.mc.plPromedio;
  return (
    <section className="panel" aria-label="Desglose del puntaje">
      <div className="panel-h">
        <h2>Desglose</h2>
        <span className="num" style={{ color: 'var(--text-strong)', fontWeight: 600 }}>{ev.ticker}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className="dot" style={{ background: color }} />{nombreEstrategia(ev.estrategia)}</span>
        <span className="sp" />
        <span className="muted" style={{ fontSize: 12, textAlign: 'right' }}>Más peso: {top.map((f) => f.c.nombre).join(', ')}</span>
      </div>
      <div className="why">
        <div className="scroll-x">
          <table className="tbl why-t">
            <thead>
              <tr>
                <th>Core</th>
                <th className="r">Calificación</th>
                <th className="r">Importancia</th>
                <th className="r">Puntos que suma<Info texto="Puntos que suma = calificación × importancia ÷ suma de importancias" /></th>
                <th style={{ width: 90 }} />
              </tr>
            </thead>
            <tbody>
              {filas.map(({ c, p, activo, peso, aporte }) => (
                <tr key={c.id} className={activo ? '' : 'off'}>
                  <td>
                    <span className="core-n">{c.nombre}{p.formula && <Info texto={p.formula} />}{!activo && <span className="dim"> · {p.sinDatos ? 'sin datos' : 'apagado'}</span>}</span>
                    <span className="rz">{p.razon}</span>
                  </td>
                  <td className="num r">{p.sinDatos ? '—' : p.sub.toFixed(1)}</td>
                  <td className="num r">{activo ? peso : '—'}</td>
                  <td className="num r" style={{ color: 'var(--text-strong)' }}>{activo ? aporte.toFixed(2) : '0.00'}</td>
                  <td><span className="bar" style={{ width: 80, margin: 0 }}><b style={{ width: `${p.sub}%`, background: p.sub >= 60 ? 'var(--up)' : p.sub >= 40 ? 'var(--amber)' : 'var(--down)' }} /></span></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Compatibilidad</td><td /><td className="num r">{ev.sumaPesos}</td><td className="num r">{ev.compatibilidad.toFixed(2)}</td><td /></tr>
            </tfoot>
          </table>
          <div className="formula">
            Compatibilidad = Σ(calificación × importancia) / Σ importancias activas = <b>{n0(ev.sumaPonderada)}</b> / <b>{ev.sumaPesos}</b> = <b style={{ color }}>{ev.compatibilidad.toFixed(1)}</b>
          </div>
        </div>
        <div className="side">
          <section>
            <h3>Compatibilidad</h3>
            <div className="big" style={{ color }}>{ev.compatibilidad.toFixed(1)}<span className="muted" style={{ fontSize: 14 }}> / 100</span></div>
            <p>Qué tanto encaja la estrategia con la empresa <b>hoy</b>, según los cores encendidos.</p>
          </section>
          <section>
            <h3>Acierto vs error · simulación<Info texto={`Simulación (Monte Carlo): acierto = caminos que terminan ganando; error = los que terminan perdiendo (suman 100%). ${mcFormula}`} /></h3>
            <div className="acierto-big">
              <span><b className="big up">{pct(aciertoMonteCarlo(ev.mc).acierto)}</b><small>acierto</small></span>
              <span><b className="big down">{pct(aciertoMonteCarlo(ev.mc).error)}</b><small>error</small></span>
            </div>
            <BarraAcierto acierto={ev.mc.probabilidad} ancho={180} />
            <p>
              Simulamos {n0(ev.mc.trayectorias)} caminos posibles del precio durante {ev.plan.dteFin} días y en {n0(ev.mc.ganadoras)} la estrategia terminó ganando.
              {' '}{Math.abs(pl) < 0.5 ? <>En promedio queda prácticamente en $0 por posición.</> : pl > 0 ? <>Ganancia promedio esperada: <b>{usdSigno(pl)}</b> por posición.</> : <>En promedio se esperaría perder <b>${n0(Math.abs(pl))}</b> por posición.</>}
            </p>
          </section>
          <section>
            <h3>Backtest<Info texto={btFormula} /></h3>
            <p style={{ marginTop: 0 }}>
              {(() => { const b = aciertoBacktest(ev.backtest); return b ? <span className="num" style={{ display: 'block', marginBottom: 4 }}><span className="muted">Histórico: </span><b className="up">{pct(b.acierto, 0)} acierto</b> · <b className="down">{pct(b.error, 0)} error</b> <BarraAcierto acierto={b.acierto} ancho={90} /></span> : null; })()}
              Probamos la estrategia en el pasado: funcionó <b className="num" style={{ color: 'var(--text-strong)' }}>{ev.backtest.ganadoras} de {ev.backtest.operaciones}</b> veces ({frecuencia(ev.backtest.acierto)}, {pct(ev.backtest.acierto, 0)}).
            </p>
          </section>
          <section style={{ borderBottom: 0 }}>
            <h3>Veredicto<Info texto="OPERABLE si la compatibilidad es de 62 o más y la probabilidad de ganar es de 50% o más; VIGILAR si la compatibilidad es de 50 o más; si no, NO RECOMENDADA. Cualquier regla de seguridad (veto) la BLOQUEA." /></h3>
            <p style={{ marginTop: 0 }}><span className={`estado ${ev.estado}`}>{ev.estado.replace('_', ' ')}</span> {veredicto(ev)}</p>
            {ev.vetos.length > 0 && <ul className="vetos">{ev.vetos.map((v) => <li key={v}>{v}</li>)}</ul>}
            <p className="note">Información educativa. El sistema sugiere; la persona decide y ejecuta.</p>
          </section>
        </div>
      </div>
    </section>
  );
}
