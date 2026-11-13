// FIC: Desglose transparente: por qué sale X de compatibilidad y Y% de probabilidad. Cada core muestra su
// sub-puntaje, su peso, su aporte y la razón; abajo, la suma con números reales (sin caja negra).
// FIC: Transparent breakdown of compatibility and probability, core by core, with the real arithmetic.
import type { CoreConfig, Evaluacion } from '../types/screener';
import { CORES } from '../lib/cores';
import { colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { n0, pct, usdSigno } from '../lib/format';

interface Props { ev: Evaluacion; config: Record<string, CoreConfig> }

export default function ScoreBreakdown({ ev, config }: Props) {
  const color = colorEstrategia(ev.estrategia);
  const filas = CORES.map((c) => {
    const p = ev.puntajes.find((x) => x.id === c.id)!;
    const cfg = config[c.id];
    const activo = cfg.activo && cfg.peso > 0;
    return { c, p, activo, peso: cfg.peso, aporte: activo ? (cfg.peso * p.sub) / ev.sumaPesos : 0 };
  });
  const top = [...filas].filter((f) => f.activo).sort((a, b) => b.aporte - a.aporte).slice(0, 3);
  const operable = ev.estado === 'OPERABLE';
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
              <tr><th>Core</th><th className="r">Sub</th><th className="r">Peso</th><th className="r">Aporte</th><th style={{ width: 90 }} /></tr>
            </thead>
            <tbody>
              {filas.map(({ c, p, activo, peso, aporte }) => (
                <tr key={c.id} className={activo ? '' : 'off'}>
                  <td>
                    <span className="core-n">{c.nombre}{!activo && <span className="dim"> · apagado</span>}</span>
                    <span className="rz">{p.razon}</span>
                    {p.formula && <span className="fx">{p.formula}</span>}
                  </td>
                  <td className="num r">{p.sub.toFixed(1)}</td>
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
            Compatibilidad = Σ(sub × peso) / Σ pesos activos = <b>{n0(ev.sumaPonderada)}</b> / <b>{ev.sumaPesos}</b> = <b style={{ color }}>{ev.compatibilidad.toFixed(1)}</b>
          </div>
        </div>
        <div className="side">
          <section>
            <h3>Compatibilidad</h3>
            <div className="big" style={{ color }}>{ev.compatibilidad.toFixed(1)}<span className="muted" style={{ fontSize: 14 }}> / 100</span></div>
            <p>Qué tanto encaja la estrategia con la empresa <b>hoy</b>, según los cores encendidos.</p>
          </section>
          <section>
            <h3>Probabilidad de ganancia</h3>
            <div className={`big ${ev.mc.probabilidad >= 0.5 ? 'up' : 'down'}`}>{pct(ev.mc.probabilidad)}</div>
            <p>Monte Carlo: <code>{n0(ev.mc.ganadoras)}</code> de <code>{n0(ev.mc.trayectorias)}</code> trayectorias terminan con ganancia al {ev.plan.dteFin}° día.</p>
            <p><code>S_T = S·e^((r−σ²/2)T + σ√T·Z)</code>, σ = IV {pct(ev.plan.iv)}, r = 5%, T = {ev.plan.dteFin}/365.</p>
            <p>P/L esperado {usdSigno(ev.mc.plPromedio)} por posición.</p>
          </section>
          <section>
            <h3>Backtest</h3>
            <p style={{ marginTop: 0 }}><b className="num" style={{ color: 'var(--text-strong)' }}>{pct(ev.backtest.acierto, 0)}</b> de acierto · {ev.backtest.ganadoras}/{ev.backtest.operaciones} ventanas de {ev.backtest.diasHabiles} días hábiles.</p>
          </section>
          <section style={{ borderBottom: 0 }}>
            <h3>Veredicto</h3>
            {ev.vetos.length
              ? <ul className="vetos">{ev.vetos.map((v) => <li key={v}>{v}</li>)}</ul>
              : <p style={{ marginTop: 0 }}><span className={`estado ${ev.estado}`}>{ev.estado.replace('_', ' ')}</span> · {operable ? 'compatibilidad ≥ 62 y probabilidad ≥ 50%.' : 'no cumple compatibilidad ≥ 62 y probabilidad ≥ 50%.'}</p>}
            <p className="note">Información educativa. El sistema sugiere; la persona decide y ejecuta.</p>
          </section>
        </div>
      </div>
    </section>
  );
}
