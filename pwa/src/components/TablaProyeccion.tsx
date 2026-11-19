// FIC: Tabla de las 10 velas de proyección (2 semanas) con soportes y resistencias, debajo de la gráfica, con el
// backtest de la misma proyección en la historia real (lib/proyeccionVelas.ts).
// FIC: Projected-candles table + its backtest summary.
import type { BacktestProyeccion, VelaProyectada } from '../lib/proyeccionVelas';
import { fechaCorta } from '../lib/dates';
import { n2, pct } from '../lib/format';

const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export interface ResultadoProyeccion { velas: VelaProyectada[]; backtest: BacktestProyeccion | null; ms: number }

export const textoBacktest = (bt: BacktestProyeccion | null) =>
  bt ? `Backtest (${bt.pruebas} pruebas): acierto dirección ${pct(bt.aciertoDireccion, 0)} · error medio ${pct(bt.errorMedioPct)} (${bt.errorMedioAtr.toFixed(1)} ATR)` : 'Backtest: sin historia suficiente';

export default function TablaProyeccion({ p }: { p: ResultadoProyeccion }) {
  if (!p.velas.length) return null;
  const bt = p.backtest;
  return (
    <details className="proy-tabla">
      <summary>
        <b>Proyección S/R · próximas 2 semanas</b> <span className="muted">· {textoBacktest(bt)} · calculado en {p.ms.toFixed(0)} ms</span>
      </summary>
      <p className="muted" style={{ margin: '6px 0', fontSize: 12 }}>
        Cada vela sale de la anterior: dirección = pendiente de los últimos 20 cierres (se apaga 15% por día), tamaño = ATR 14,
        y los soportes/resistencias de la gráfica funcionan como barreras: rebota en ellos, salvo que la tendencia sea fuerte
        (ADX ≥ 25) y el nivel tenga 2 toques o menos (ruptura; el nivel cambia de papel). Es una proyección, no un pronóstico.
        {bt?.aciertoEventos != null ? ` En el backtest, ${pct(bt.aciertoEventos, 0)} de los ${bt.eventos} rebotes/rupturas proyectados sí pasaron.` : ''}
      </p>
      <div className="scroll-x">
        <table className="tbl">
          <thead><tr><th>Día</th><th className="r">Apertura</th><th className="r">Máximo</th><th className="r">Mínimo</th><th className="r">Cierre</th><th>Evento</th></tr></thead>
          <tbody>
            {p.velas.map((v) => (
              <tr key={v.fecha}>
                <td className="num">{DIA[new Date(`${v.fecha}T12:00:00Z`).getUTCDay()]} {fechaCorta(v.fecha)}</td>
                <td className="num r">{n2(v.o)}</td><td className="num r">{n2(v.h)}</td><td className="num r">{n2(v.l)}</td>
                <td className={`num r ${v.c >= v.o ? 'up' : 'down'}`}>{n2(v.c)}</td>
                <td className={v.evento === 'SIN_NIVEL' ? 'muted' : v.evento.startsWith('RUPTURA') ? 'amber' : ''}>{v.texto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
