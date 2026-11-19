// FIC: Tabla "Mejor entrada en los próximos 15 días" del contrato elegido (cálculo en lib/entrada15.ts).
// La fila de HOY usa las primas reales de la cadena; las demás son proyecciones y se marcan así en pantalla.
// FIC: Next-15-days entry table (today = real, later = projection), best row highlighted.
import { useMemo } from 'react';
import type { EventoCalendario, Plan } from '../types/screener';
import { DIAS_VENTANA, evaluarProximosDias } from '../lib/entrada15';
import { fechaCorta } from '../lib/dates';
import { n2, pct, usdSigno } from '../lib/format';

const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export default function ProximosDias({ plan, calendario }: { plan: Plan; calendario: EventoCalendario[] }) {
  const filas = useMemo(() => evaluarProximosDias(plan, calendario), [plan, calendario]);
  const mejor = filas.find((f) => f.mejor);
  return (
    <section className="panel proximos" aria-label={`Mejor entrada en los próximos ${DIAS_VENTANA} días`}>
      <div className="panel-h">
        <h2>Mejor entrada en los próximos {DIAS_VENTANA} días</h2><span className="sp" />
        <span className="muted" style={{ fontSize: 12 }}>{plan.ticker} · mismo contrato, vence {fechaCorta(plan.fechaFin)}</span>
      </div>
      <p className="muted proximos-nota">
        <b>Hoy</b> usa las primas <b>reales</b> de la cadena. Los demás días son <b className="proy">proyección</b>: mismo precio de la acción
        ({n2(plan.spot)}) y misma IV real de cada pata; la prima solo cambia por el paso del tiempo. La probabilidad y el valor
        esperado salen de Monte Carlo hasta el vencimiento. No es un pronóstico del precio.
      </p>
      {!filas.length
        ? <p className="muted" style={{ margin: '0 12px 12px', fontSize: 12.5 }}>El contrato vence en menos de una semana: no hay días de entrada que evaluar.</p>
        : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr>
                <th>Entrada</th><th>Dato</th><th className="r">Días al vencer</th><th className="r">Strike</th><th className="r">Prima (pata principal)</th>
                <th className="r">Neto por estructura</th><th className="r">Prob. de ganar</th><th className="r">Valor esperado</th><th>Eventos antes de vencer</th>
              </tr></thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.fecha} className={f.mejor ? 'mejor-fila' : undefined} aria-current={f.mejor ? 'true' : undefined}>
                    <td className="num">{f.mejor ? '★ ' : ''}{DIA[new Date(`${f.fecha}T12:00:00Z`).getUTCDay()]} {fechaCorta(f.fecha)}{f.real ? ' (hoy)' : ''}</td>
                    <td>{f.real ? <span className="tag ok">Real</span> : <span className="tag proy">Proyección</span>}</td>
                    <td className="num r">{f.dte}</td>
                    <td className="num r">{n2(f.strike)}{f.strikeSecundario != null ? ` / ${n2(f.strikeSecundario)}` : ''}</td>
                    <td className="num r">{n2(f.prima)}</td>
                    <td className={`num r ${f.neto >= 0 ? 'up' : 'down'}`}>{usdSigno(f.neto)}</td>
                    <td className="num r">{pct(f.probabilidad)}</td>
                    <td className={`num r ${f.valorEsperado >= 0 ? 'up' : 'down'}`}>{usdSigno(f.valorEsperado)}</td>
                    <td className="muted" style={{ fontSize: 11.5 }}>{f.eventos.join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {mejor && (
        <p className="proximos-mejor">
          ★ Mejor entrada: <b>{fechaCorta(mejor.fecha)}{mejor.real ? ' (hoy)' : ''}</b> · probabilidad {pct(mejor.probabilidad)} · valor esperado {usdSigno(mejor.valorEsperado)}
          {mejor.real ? '' : ' (proyección: confirma la prima real ese día antes de entrar)'}.
        </p>
      )}
    </section>
  );
}
