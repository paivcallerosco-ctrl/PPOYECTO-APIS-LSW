// FIC: Bitácora de señales: todo lo que el código detectó sobre la empresa, en una sola tabla desplegable, para que lo que
// hace el programa no sea invisible: en qué fecha, en qué strike o nivel y a qué precio se da cada señal.
// Junta lo que ya se calcula (cruces de medias, soportes y resistencias, actividad inusual de opciones, noticias y
// calendario); no calcula nada nuevo. Al pasar el mouse por un cruce o una noticia se resalta en la gráfica.
// FIC: Signal log: one collapsible table with the date, strike/level and price of every signal the code detected.
import { useMemo, useState } from 'react';
import type { Analisis } from '../types/screener';
import type { Resaltado } from './CandleChart';
import { n0, n2 } from '../lib/format';
import { PARAMETROS_INDICADORES } from '../lib/indicadores';

type CoreBitacora = 'tendencia' | 'indicadores' | 'sr' | 'actividad' | 'noticias' | 'calendario';

const NOMBRE: Record<CoreBitacora, string> = {
  tendencia: 'Tendencia y cruces',
  indicadores: 'Indicadores',
  sr: 'Soportes y resistencias',
  actividad: 'Actividad de opciones',
  noticias: 'Noticias',
  calendario: 'Calendario de eventos',
};

interface Fila {
  clave: string;
  /** yyyy-mm-dd; null = vigente hoy (no tiene fecha propia) */
  fecha: string | null;
  core: CoreBitacora;
  senal: string;
  tono: 'up' | 'down' | 'muted';
  /** Strike del contrato o precio del nivel; null si la señal no tiene */
  nivel: number | null;
  /** Precio de la acción en esa fecha (cierre) o el actual si la señal está vigente */
  precio: number | null;
  detalle: string;
  resalta?: Resaltado;
}

interface Props { a: Analisis; resaltado: Resaltado | null; onResaltar: (r: Resaltado | null) => void }

const TIPO_CAL: Record<string, string> = { RESULTADOS: 'Resultados', FOMC: 'FOMC', OPEX: 'Vencimiento', EX_DIVIDENDO: 'Ex-dividendo' };

const filasDe = (a: Analisis): Fila[] => {
  const filas: Fila[] = [];

  for (const c of a.cruces) {
    const v = a.velas[c.idx];
    if (!v) continue;
    filas.push({
      clave: `cruce-${c.idx}`, fecha: v.fecha, core: 'tendencia', senal: c.tipo, tono: c.tipo === 'COMPRA' ? 'up' : 'down',
      nivel: null, precio: c.precio, detalle: c.motivo, resalta: { tipo: 'cruce', idx: c.idx },
    });
  }

  // Indicadores: las señales con fecha (RSI y MACD) y, vigentes hoy, el valor actual de RSI, MACD y ATR
  const TXT_IND: Record<string, string> = { RSI_SOBRECOMPRA: 'RSI sobrecompra', RSI_SOBREVENTA: 'RSI sobreventa', MACD_ALCISTA: 'MACD alcista', MACD_BAJISTA: 'MACD bajista' };
  for (const s of a.senalesInd) {
    const v = a.velas[s.idx];
    if (!v) continue;
    filas.push({
      clave: `ind-${s.idx}-${s.tipo}`, fecha: v.fecha, core: 'indicadores', senal: TXT_IND[s.tipo], tono: s.tipo === 'RSI_SOBREVENTA' || s.tipo === 'MACD_ALCISTA' ? 'up' : 'down',
      nivel: null, precio: s.precio, detalle: s.motivo, resalta: { tipo: 'indicador', idx: s.idx },
    });
  }
  const zonaRsi = a.rsi >= 70 ? 'sobrecompra' : a.rsi <= 30 ? 'sobreventa' : 'neutral';
  filas.push(
    { clave: 'ind-rsi-hoy', fecha: null, core: 'indicadores', senal: `RSI ${PARAMETROS_INDICADORES.rsi}`, tono: a.rsi >= 70 ? 'down' : a.rsi <= 30 ? 'up' : 'muted', nivel: a.rsi, precio: a.spot, detalle: `RSI actual ${a.rsi.toFixed(1)} (${zonaRsi}); sobrecompra desde 70, sobreventa hasta 30` },
    { clave: 'ind-macd-hoy', fecha: null, core: 'indicadores', senal: `MACD ${PARAMETROS_INDICADORES.macd.rapida}/${PARAMETROS_INDICADORES.macd.lenta}/${PARAMETROS_INDICADORES.macd.senal}`, tono: a.macdHist >= 0 ? 'up' : 'down', nivel: a.macdHist, precio: a.spot, detalle: `Histograma ${a.macdHist >= 0 ? 'positivo' : 'negativo'} (${a.macdHist.toFixed(2)})` },
    { clave: 'ind-atr-hoy', fecha: null, core: 'indicadores', senal: `ATR ${PARAMETROS_INDICADORES.atr}`, tono: 'muted', nivel: a.atr, precio: a.spot, detalle: `La acción se mueve unos ${n2(a.atr)} dólares al día (${((a.atr / a.spot) * 100).toFixed(1)}% del precio)` },
  );

  for (const n of [...a.soportes, ...a.resistencias]) {
    const dist = ((n.precio / a.spot) - 1) * 100;
    filas.push({
      clave: `sr-${n.tipo}-${n.precio}`, fecha: null, core: 'sr', senal: n.tipo, tono: n.tipo === 'SOPORTE' ? 'up' : 'down',
      nivel: n.precio, precio: a.spot, detalle: `${n.toques} toques · fuerza ${Math.round(n.fuerza * 100)}% · ${dist >= 0 ? '+' : ''}${dist.toFixed(1)}% del precio actual`,
    });
  }

  for (const k of a.actividad?.inusuales ?? []) {
    filas.push({
      clave: `act-${k.occ}`, fecha: null, core: 'actividad', senal: `${k.tipo} inusual`, tono: k.tipo === 'CALL' ? 'up' : 'down',
      nivel: k.strike, precio: a.spot,
      detalle: `vence ${k.vence} · volumen ${n0(k.volumen)} contra open interest ${n0(k.openInterest)}${k.ratio != null ? ` (${k.ratio.toFixed(1)}x)` : ''}`,
    });
  }

  a.noticias.forEach((n, i) => {
    filas.push({
      clave: `not-${i}-${n.fecha}`, fecha: n.fecha, core: 'noticias', senal: `${n.tipo.toLowerCase()} · ${n.tono.toLowerCase()}`,
      tono: n.tono === 'POSITIVO' ? 'up' : n.tono === 'NEGATIVO' ? 'down' : 'muted',
      nivel: null, precio: n.idx >= 0 ? a.velas[n.idx]?.c ?? null : null, detalle: `${n.titular} (impacto ${n.impacto.toLowerCase()})`,
      resalta: n.idx >= 0 ? { tipo: 'news', idx: n.idx } : undefined,
    });
  });

  for (const e of a.calendario) {
    filas.push({
      clave: `cal-${e.tipo}-${e.fecha}`, fecha: e.fecha, core: 'calendario', senal: TIPO_CAL[e.tipo] ?? e.tipo, tono: 'muted',
      nivel: null, precio: null, detalle: e.etiqueta,
    });
  }

  // Primero lo vigente hoy (sin fecha propia); después por fecha, la más reciente arriba
  return filas.sort((x, y) => {
    if (!x.fecha || !y.fecha) return x.fecha ? 1 : y.fecha ? -1 : 0;
    return y.fecha.localeCompare(x.fecha);
  });
};

export default function Bitacora({ a, resaltado, onResaltar }: Props) {
  const [core, setCore] = useState<CoreBitacora | 'todos'>('todos');
  const filas = useMemo(() => filasDe(a), [a]);
  const visibles = core === 'todos' ? filas : filas.filter((f) => f.core === core);
  const cuenta = (c: CoreBitacora) => filas.filter((f) => f.core === c).length;

  return (
    <details className="panel bitacora">
      <summary className="panel-h">
        <h2>Bitácora de señales</h2>
        <span className="sp" />
        <span className="muted" style={{ fontSize: 12 }}>{filas.length} registros · fecha, strike o nivel y precio de cada señal</span>
      </summary>
      <div className="bitacora-f">
        <label htmlFor="bitacora-core">Mostrar</label>
        <select id="bitacora-core" value={core} onChange={(ev) => setCore(ev.target.value as CoreBitacora | 'todos')}>
          <option value="todos">Todos los cores ({filas.length})</option>
          {(Object.keys(NOMBRE) as CoreBitacora[]).map((c) => <option key={c} value={c}>{NOMBRE[c]} ({cuenta(c)})</option>)}
        </select>
        <span className="muted" style={{ fontSize: 11.5 }}>Los soportes, resistencias y contratos inusuales no tienen fecha propia: son los vigentes hoy.</span>
      </div>
      {!visibles.length
        ? <p className="muted" style={{ margin: '8px 12px 12px', fontSize: 12 }}>No hay registros de este core para {a.perfil.ticker}.</p>
        : (
          <div className="scroll-x bitacora-t">
            <table className="tbl">
              <thead><tr><th>Fecha</th><th>Core</th><th>Señal</th><th className="r">Strike / nivel</th><th className="r">Precio</th><th>Detalle</th></tr></thead>
              <tbody>
                {visibles.map((f) => {
                  const on = f.resalta && resaltado?.tipo === f.resalta.tipo && resaltado.idx === f.resalta.idx;
                  return (
                    <tr key={f.clave} className={on ? 'hl' : ''}
                      onMouseEnter={() => { if (f.resalta) onResaltar(f.resalta); }} onMouseLeave={() => { if (f.resalta) onResaltar(null); }}>
                      <td className="num muted">{f.fecha ?? 'vigente'}</td>
                      <td className="muted">{NOMBRE[f.core]}</td>
                      <td className={f.tono}>{f.senal}</td>
                      <td className="num r">{f.nivel != null ? n2(f.nivel) : '—'}</td>
                      <td className="num r">{f.precio != null ? n2(f.precio) : '—'}</td>
                      <td className="t">{f.detalle}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
    </details>
  );
}
