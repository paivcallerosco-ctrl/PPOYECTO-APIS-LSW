// FIC: Tablas de abajo: actividad inusual de opciones (volumen contra open interest, de Alpaca) y noticias (sincronizadas
// con las marcas de la gráfica: al pasar el mouse se resaltan).
// FIC: Unusual options activity and news tables (news linked to chart markers).
import type { Analisis, Noticia } from '../types/screener';
import type { Resaltado } from './CandleChart';
import { fechaCorta } from '../lib/dates';
import { n0, n2 } from '../lib/format';
import { detalleRazones } from '../lib/actividad';
import RazonFuente from './RazonFuente';
import { detectarGaps, etiquetaGap } from '../lib/gaps';
import { nombreBroker } from '../broker/broker';
import { ordenarNoticias } from '../lib/noticiasOrden';

interface Props { a: Analisis; noticiasOriginales?: Omit<Noticia, 'idx'>[]; errorNoticias?: string | null; resaltado: Resaltado | null; onResaltar: (r: Resaltado | null) => void }

export default function EventTables({ a, noticiasOriginales, errorNoticias, resaltado, onResaltar }: Props) {
  // Noticias posteriores al último cierre y de fines de semana no tienen vela asociada, pero sí deben mostrarse.
  const noticias = noticiasOriginales
    ? ordenarNoticias(noticiasOriginales.map((n) => ({ ...n, idx: a.noticias.find((m) => m.fecha === n.fecha && m.titular === n.titular)?.idx ?? -1 })))
    : [...a.noticias].reverse();
  const ac = a.actividad;
  const broker = nombreBroker();
  // Gap de hoy: evento inusual de precio por sí mismo (aunque ningún contrato haya salido inusual)
  const gapHoy = detectarGaps(a.velas.slice(-2))[0] ?? null;
  return (
    <div className="bottom">
      <section className="panel inst" aria-label="Actividad inusual de opciones">
        <div className="panel-h">
          <h2>Actividad inusual de opciones</h2><span className="sp" />
          <span className="muted" style={{ fontSize: 12 }}>
            {ac ? <>Hoy: {n0(ac.volumenCalls)} calls y {n0(ac.volumenPuts)} puts negociadas · Put/Call {ac.putCall != null ? n2(ac.putCall) : '—'}</> : `Opciones de ${broker}`}
          </span>
        </div>
        {gapHoy && (
          <p className={`evento-gap ${gapHoy.tipo === 'ALCISTA' ? 'up' : 'down'}`} role="status">
            <b>Evento inusual de hoy: {etiquetaGap(gapHoy)}</b> — abrió en {n2(gapHoy.apertura)} contra el cierre anterior de {n2(gapHoy.cierrePrevio)}
            ({gapHoy.rellenado ? 'ya se rellenó hoy' : 'sigue abierto'}). Cuenta como razón solo para los {gapHoy.tipo === 'ALCISTA' ? 'calls (gap alcista ↔ calls)' : 'puts (gap bajista ↔ puts)'}.
          </p>
        )}
        {ac?.operaciones && (
          <p className="evento-gap" role="note">
            <b>Operaciones de la acción</b> (sesión {ac.operaciones.sesion}, muestra de {ac.operaciones.operaciones.toLocaleString('en-US')} operaciones):{' '}
            {ac.operaciones.pctOperacionesOdd != null ? `${ac.operaciones.pctOperacionesOdd}% de las operaciones fueron odd lots (menos de 100 acciones), ${ac.operaciones.pctAccionesOdd ?? '—'}% del volumen` : 'sin operaciones'}
            {ac.operaciones.bloques ? ` · ${ac.operaciones.bloques} bloque${ac.operaciones.bloques === 1 ? '' : 's'} de 10,000+ acciones (el mayor, ${ac.operaciones.mayor.toLocaleString('en-US')})` : ''}.{' '}
            <span className="fuente fuente-ESTANDAR" title="Lote redondo = 100 acciones; odd lot = menos de 100 (Alpaca las marca con la condición I). Bloque = 10,000 acciones o más en una sola operación." tabIndex={0}>Estándar ⓘ</span>{' '}
            <span className="muted">Dato de contexto: hoy en día la mayoría de las operaciones de acciones son odd lots, así que un % alto es normal. {ac.operaciones.nota}</span>
          </p>
        )}
        {!ac
          ? <p className="muted" style={{ margin: '8px 12px 12px', fontSize: 12 }}>{broker === 'Alpaca' ? 'No llegaron los datos de opciones de esta empresa.' : `Sin datos: ${broker} no entregó la actividad de opciones de esta empresa.`}</p>
          : !ac.inusuales.length
            ? <p className="muted" style={{ margin: '8px 12px 12px', fontSize: 12 }}>Hoy ningún contrato tuvo volumen mayor a su open interest (con al menos 100 contratos).</p>
            : (
              <div className="scroll-x">
                <table className="tbl">
                  <thead><tr><th>Contrato</th><th>Vence</th><th className="r">Volumen</th><th className="r">Open interest</th><th className="r">Volumen / OI</th><th className="r">Prima negociada</th><th>¿Por qué se marcó?</th></tr></thead>
                  <tbody>
                    {ac.inusuales.map((c) => (
                      <tr key={c.occ} title="Volumen del día mayor que los contratos abiertos: entró dinero nuevo a ese contrato">
                        <td className={c.tipo === 'CALL' ? 'up' : 'down'}>{c.tipo === 'CALL' ? '▲ Call' : '▼ Put'} {n2(c.strike)}</td>
                        <td className="num muted">{fechaCorta(c.vence)}</td>
                        <td className="num r">{n0(c.volumen)}</td>
                        <td className="num r">{n0(c.openInterest)}</td>
                        <td className="num r" style={{ color: 'var(--text-strong)' }}>{c.ratio != null ? `${c.ratio.toFixed(1)}×` : '—'}</td>
                        <td className="num r">{c.primaTotal != null ? `$${n0(c.primaTotal)}` : '—'}</td>
                        <td className="razones-celda">{detalleRazones(c, a.velas).map((r, i) => <span key={r.texto}>{i ? ' · ' : ''}<RazonFuente r={r} /></span>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </section>
      <section className="panel news" aria-label="Noticias">
        <div className="panel-h"><h2>Noticias</h2><span className="sp" /><span className="muted" style={{ fontSize: 12 }}>Vía Alpaca · últimos 7 días · fuente original en cada titular{broker !== 'Alpaca' ? ` · broker operativo: ${broker}` : ''}</span></div>
        {!noticias.length
          ? <p className={errorNoticias ? 'down' : 'muted'} style={{ margin: '8px 12px 12px', fontSize: 12 }}>{errorNoticias ? `No se pudieron consultar las noticias de Alpaca: ${errorNoticias}` : 'No hay noticias de Alpaca para esta empresa en los últimos 7 días.'}</p>
          : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>Fecha</th><th>Titular</th><th>Tipo</th><th>Tono</th><th>Impacto</th></tr></thead>
                <tbody>
                  {noticias.map((e, k) => (
                    <tr key={`${k}-${e.fecha}-${e.titular}`} className={e.idx >= 0 && resaltado?.tipo === 'news' && resaltado.idx === e.idx ? 'hl' : ''} onMouseEnter={() => { if (e.idx >= 0) onResaltar({ tipo: 'news', idx: e.idx }); }} onMouseLeave={() => onResaltar(null)}>
                      <td className="num muted">{fechaCorta(e.fecha)}</td>
                      <td className="t">{e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.titular}</a> : e.titular}<div className="muted" style={{ fontSize: 11 }}>{e.fuente}</div></td>
                      <td className="muted">{e.tipo.toLowerCase()}</td>
                      <td className={e.tono === 'POSITIVO' ? 'up' : e.tono === 'NEGATIVO' ? 'down' : 'muted'}>{e.tono.toLowerCase()}</td>
                      <td className="num">{e.impacto}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}
