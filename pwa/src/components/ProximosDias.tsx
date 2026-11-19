// FIC: Tabla "Mejor entrada en los próximos N días" del contrato elegido (cálculo en lib/entrada15.ts). N lo elige la
// persona (atajos 5, 15, 30, 45, 60 o cualquier número de 1 a 90); por defecto 15.
// La fila de HOY usa las primas reales de la cadena; las demás son proyecciones y se marcan así en pantalla. Si un día
// el contrato ya vencería, la fila se rola al siguiente vencimiento REAL ya cargado (se marca "rolado").
// FIC: Next-N-days entry table (user-selected horizon; today = real, later = projection), best row highlighted.
import { useMemo, useState } from 'react';
import type { EventoCalendario, Plan } from '../types/screener';
import { DIAS_MAX_VENTANA, DIAS_VENTANA, evaluarEntradas, normalizarDias } from '../lib/entrada15';
import { fechaCorta } from '../lib/dates';
import { n2, pct, usdSigno } from '../lib/format';

const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const ATAJOS = [5, 15, 30, 45, 60];

interface Props {
  plan: Plan;
  calendario: EventoCalendario[];
  /** Vencimientos con cadena real ya cargada (para rolar) */
  vencimientos: string[];
  /** Arma el plan de la misma estrategia con otro vencimiento (cadena real de esa fecha) */
  planPara: (vence: string) => Plan | null;
}

export default function ProximosDias({ plan, calendario, vencimientos, planPara }: Props) {
  const [dias, setDias] = useState(DIAS_VENTANA);
  const [texto, setTexto] = useState(String(DIAS_VENTANA));
  const valido = normalizarDias(texto);
  const r = useMemo(() => evaluarEntradas(plan, calendario, { dias, vencimientos, planPara }), [plan, calendario, dias, vencimientos.join(','), planPara]); // eslint-disable-line react-hooks/exhaustive-deps
  const { filas, sinVencimiento } = r;
  const mejor = filas.find((f) => f.mejor);
  const elegir = (n: number) => { setDias(n); setTexto(String(n)); };
  const hayRolados = filas.some((f) => f.rolado);
  return (
    <section className="panel proximos" aria-label={`Mejor entrada en los próximos ${dias} días`}>
      <div className="panel-h proximos-h">
        <h2>Mejor entrada en los próximos {dias} días</h2>
        <div className="seg" role="group" aria-label="Horizonte en días">
          {ATAJOS.map((n) => <button key={n} type="button" className={dias === n ? 'on' : ''} onClick={() => elegir(n)}>{n}</button>)}
        </div>
        <label className="proximos-dias">
          <span className="muted">Días:</span>
          <input type="number" min={1} max={DIAS_MAX_VENTANA} step={1} value={texto} aria-invalid={valido == null}
            aria-label={`Horizonte en días de calendario (1 a ${DIAS_MAX_VENTANA})`}
            onChange={(e) => { setTexto(e.target.value); const n = normalizarDias(e.target.value); if (n != null) setDias(n); }} />
        </label>
        {valido == null && <span className="down" role="alert" style={{ fontSize: 12 }}>Escribe un entero de 1 a {DIAS_MAX_VENTANA}.</span>}
        <span className="sp" />
        <span className="muted" style={{ fontSize: 12 }}>{plan.ticker} · contrato que vence {fechaCorta(plan.fechaFin)}</span>
      </div>
      <p className="muted proximos-nota">
        <b>Hoy</b> usa las primas <b>reales</b> de la cadena. Los demás días son <b className="proy">proyección</b>: mismo precio de la acción
        ({n2(plan.spot)}) y misma IV real de cada pata; la prima solo cambia por el paso del tiempo. La probabilidad y el valor
        esperado salen de Monte Carlo hasta el vencimiento. No es un pronóstico del precio. Días de calendario; solo se listan
        días hábiles de bolsa.{hayRolados ? ' Las filas "rolado" pasan al siguiente vencimiento real cargado porque el contrato original ya vencería.' : ''}
      </p>
      {!filas.length
        ? <p className="muted" style={{ margin: '0 12px 12px', fontSize: 12.5 }}>No hay días de entrada que evaluar: el contrato vence en menos de una semana y no hay otro vencimiento real cargado.</p>
        : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr>
                <th>Entrada</th><th>Dato</th><th>Vence</th><th className="r">Días al vencer</th><th className="r">Strike</th><th className="r">Prima (pata principal)</th>
                <th className="r">Neto por estructura</th><th className="r">Prob. de ganar</th><th className="r">Valor esperado</th><th>Eventos antes de vencer</th>
              </tr></thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.fecha} className={f.mejor ? 'mejor-fila' : undefined} aria-current={f.mejor ? 'true' : undefined}>
                    <td className="num">{f.mejor ? '★ ' : ''}{DIA[new Date(`${f.fecha}T12:00:00Z`).getUTCDay()]} {fechaCorta(f.fecha)}{f.real ? ' (hoy)' : ''}</td>
                    <td>{f.real ? <span className="tag ok">Real</span> : <span className="tag proy">Proyección</span>}</td>
                    <td className="num">{fechaCorta(f.vence)}{f.rolado ? <span className="tag warn" style={{ marginLeft: 6 }}>rolado</span> : null}</td>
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
      {sinVencimiento.length > 0 && (
        <p className="proximos-aviso" role="status">
          Desde el {fechaCorta(sinVencimiento[0])} no hay un vencimiento real cargado lo bastante lejos (con al menos 7 días): esos {sinVencimiento.length} días
          no se evalúan. Elige un vencimiento más lejano en el panel operativo para cubrirlos.
        </p>
      )}
      {mejor && (
        <p className="proximos-mejor">
          ★ Mejor entrada: <b>{fechaCorta(mejor.fecha)}{mejor.real ? ' (hoy)' : ''}</b> · vence {fechaCorta(mejor.vence)} · strike {n2(mejor.strike)} · probabilidad {pct(mejor.probabilidad)} · valor esperado {usdSigno(mejor.valorEsperado)}
          {mejor.real ? '' : ' (proyección: confirma la prima real ese día antes de entrar)'}.
        </p>
      )}
    </section>
  );
}
