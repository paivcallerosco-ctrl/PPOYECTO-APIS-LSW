// FIC: Tabla de las 10 velas de proyección (2 semanas) con soportes y resistencias y su rango probable (80%), debajo
// de la gráfica, con el backtest walk-forward de la misma proyección en la historia real (lib/proyeccionVelas.ts).
// FIC: Projected-candles table with the 80% range + its walk-forward backtest summary.
import { nombreModelo, type BacktestProyeccion, type ProyeccionCompleta } from '../lib/proyeccionVelas';
import { fechaCorta } from '../lib/dates';
import { n2, pct } from '../lib/format';

const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export interface ResultadoProyeccion extends ProyeccionCompleta { ms: number }

/** Lo que cabe en la etiqueta de arriba de la gráfica. */
export const textoEncabezado = (p: ResultadoProyeccion) => {
  const fin = p.velas[p.velas.length - 1];
  const partes = [`Proyección 2 semanas · rango 80%: ${n2(fin.bajo)}–${n2(fin.alto)}`];
  if (p.probSubir != null) partes.push(`prob. de subir ${pct(p.probSubir, 0)}`);
  if (p.backtest?.coberturaRango != null) partes.push(`backtest: el rango acertó ${pct(p.backtest.coberturaRango, 0)}`);
  return partes.join(' · ');
};

export const textoBacktest = (bt: BacktestProyeccion | null) => {
  if (!bt) return 'Backtest: sin historia suficiente';
  const rango = bt.coberturaRango != null ? `el cierre real cayó dentro del rango ${pct(bt.coberturaRango, 0)} de ${bt.pruebasRango} veces` : 'rango sin calibrar (pocas pruebas)';
  return `Backtest (${bt.pruebas} pruebas): ${rango} · error medio ${pct(bt.errorMedioPct)} (${bt.errorMedioAtr.toFixed(1)} ATR) vs ${pct(bt.errorIgualPct)} si se queda igual`;
};

export default function TablaProyeccion({ p }: { p: ResultadoProyeccion }) {
  if (!p.velas.length) return null;
  const bt = p.backtest;
  const fin = p.velas[p.velas.length - 1];
  return (
    <details className="proy-tabla">
      <summary>
        <b>Proyección · próximas 2 semanas</b> <span className="muted">· {textoBacktest(bt)} · calculado en {p.ms.toFixed(0)} ms</span>
      </summary>
      <p className="muted" style={{ margin: '6px 0', fontSize: 12 }}>
        Nadie conoce el camino exacto, por eso se muestran dos cosas. <b>El rango probable</b> (zona sombreada): en la historia de esta
        empresa, 8 de cada 10 veces el cierre real quedó adentro; para el día 10 va de <b>{n2(fin.bajo)}</b> a <b>{n2(fin.alto)}</b>.
        Su ancho sale de la volatilidad diaria ({pct(p.volDiaria)} {p.volFuente === 'IV' ? 'con la IV de Alpaca, porque hay reporte de resultados en estas 2 semanas' : 'HV20'}) × √días
        × los errores reales del backtest. <b>Las velas</b> son el camino central: modelo <b>{nombreModelo(p.modelo)}</b>, el que menos se equivocó en esta empresa
        {bt ? ` (${bt.errorPorModelo.map((e) => `${nombreModelo(e.modelo)} ${pct(e.errorPct)}`).join(' · ')})` : ''}.
        Con S/R, los soportes y resistencias funcionan como barreras: rebota en ellos, salvo que la tendencia sea fuerte (ADX ≥ 25) y el nivel tenga
        2 toques o menos (ruptura; el nivel cambia de papel).
        {p.probSubir != null ? ` Probabilidad de que el día 10 cierre arriba de hoy: ${pct(p.probSubir, 0)}.` : ''}
        {bt?.aciertoDireccion != null ? ` Dirección: acertó ${pct(bt.aciertoDireccion, 0)} de las ${bt.pruebasDireccion} veces que marcó sube o baja.` : ''}
        {bt?.aciertoEventos != null ? ` De los ${bt.eventos} rebotes/rupturas proyectados, ${pct(bt.aciertoEventos, 0)} sí pasaron.` : ''}
        {' '}El backtest no hace trampa: en cada punto del pasado el modelo y el rango se eligieron solo con lo que ya se sabía ese día.
        {p.resultadosEnVentana ? ' Ojo: hay reporte de resultados en estas 2 semanas, el precio puede brincar más de lo normal.' : ''} Es una proyección, no un pronóstico.
      </p>
      <div className="scroll-x">
        <table className="tbl">
          <thead><tr><th>Día</th><th className="r">Apertura</th><th className="r">Máximo</th><th className="r">Mínimo</th><th className="r">Cierre</th><th className="r">Rango 80% del cierre</th><th>Evento</th></tr></thead>
          <tbody>
            {p.velas.map((v) => (
              <tr key={v.fecha}>
                <td className="num">{DIA[new Date(`${v.fecha}T12:00:00Z`).getUTCDay()]} {fechaCorta(v.fecha)}</td>
                <td className="num r">{n2(v.o)}</td><td className="num r">{n2(v.h)}</td><td className="num r">{n2(v.l)}</td>
                <td className={`num r ${v.c > v.o ? 'up' : v.c < v.o ? 'down' : ''}`}>{n2(v.c)}</td>
                <td className="num r muted">{n2(v.bajo)} – {n2(v.alto)}</td>
                <td className={v.evento === 'SIN_NIVEL' ? 'muted' : v.evento.startsWith('RUPTURA') ? 'amber' : ''}>{v.texto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
