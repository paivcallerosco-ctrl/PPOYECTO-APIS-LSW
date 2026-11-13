// FIC: Tablas de noticias e institucionales sincronizadas con las marcas de la gráfica (al pasar el mouse se resaltan).
// FIC: News and institutional tables linked to chart markers (hover highlights both).
import type { Analisis } from '../types/screener';
import type { Resaltado } from './CandleChart';
import { fechaCorta } from '../lib/dates';
import { montoM } from '../lib/format';

interface Props { a: Analisis; resaltado: Resaltado | null; onResaltar: (r: Resaltado | null) => void }

export default function EventTables({ a, resaltado, onResaltar }: Props) {
  const noticias = [...a.noticias].reverse();
  const inst = [...a.institucional].reverse();
  return (
    <div className="bottom">
      <section className="panel news" aria-label="Noticias">
        <div className="panel-h"><h2>Noticias</h2><span className="sp" /><span className="muted" style={{ fontSize: 12 }}>Fuente: GET /noticias (Benzinga vía Alpaca)</span></div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Titular</th><th>Tipo</th><th>Tono</th><th>Impacto</th></tr></thead>
            <tbody>
              {noticias.map((e) => (
                <tr key={e.idx} className={resaltado?.tipo === 'news' && resaltado.idx === e.idx ? 'hl' : ''} onMouseEnter={() => onResaltar({ tipo: 'news', idx: e.idx })} onMouseLeave={() => onResaltar(null)}>
                  <td className="num muted">{fechaCorta(e.fecha)}</td>
                  <td className="t">{e.titular}</td>
                  <td className="muted">{e.tipo.toLowerCase()}</td>
                  <td className={e.tono === 'POSITIVO' ? 'up' : e.tono === 'NEGATIVO' ? 'down' : 'muted'}>{e.tono.toLowerCase()}</td>
                  <td className="num">{e.impacto}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel inst" aria-label="Movimientos institucionales">
        <div className="panel-h"><h2>Institucionales</h2><span className="sp" /><span className="muted" style={{ fontSize: 12 }}>13F y flujo de opciones · M USD</span></div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Fondo</th><th>Fuente</th><th>Lado</th><th className="r">Monto</th></tr></thead>
            <tbody>
              {inst.map((e) => (
                <tr key={e.idx} title={e.detalle} className={resaltado?.tipo === 'inst' && resaltado.idx === e.idx ? 'hl' : ''} onMouseEnter={() => onResaltar({ tipo: 'inst', idx: e.idx })} onMouseLeave={() => onResaltar(null)}>
                  <td className="num muted">{fechaCorta(e.fecha)}</td>
                  <td style={{ color: 'var(--text-strong)' }}>{e.fondo}</td>
                  <td className="muted">{e.fuente}</td>
                  <td className={e.lado === 'COMPRA' ? 'up' : 'down'}>{e.lado.toLowerCase()}</td>
                  <td className="num r">{montoM(e.montoM)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
