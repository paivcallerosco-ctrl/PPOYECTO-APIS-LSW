// FIC: Bitácora de señales: todo lo que el código detectó sobre la empresa, en una sola tabla desplegable, para que lo que
// hace el programa no sea invisible: en qué fecha, en qué strike o nivel y a qué precio se da cada señal.
// Junta lo que ya se calcula (cruces de medias, soportes y resistencias, actividad inusual de opciones, noticias y
// calendario); no calcula nada nuevo. Al pasar el mouse por un cruce o una noticia se resalta en la gráfica.
// FIC: Signal log: one collapsible table with the date, strike/level and price of every signal the code detected.
import { useMemo, useState } from 'react';
import type { Analisis } from '../types/screener';
import type { Resaltado, Visibles } from './CandleChart';
import { n0, n2 } from '../lib/format';
import { strikeReferencia, strikesListados } from '../lib/strikes';

type CoreBitacora = 'tendencia' | 'indicadores' | 'confluencia' | 'sr' | 'actividad' | 'noticias' | 'calendario';

const NOMBRE: Record<CoreBitacora, string> = {
  tendencia: 'Tendencia y cruces',
  indicadores: 'Indicadores',
  confluencia: 'Confluencia (técnico + indicadores)',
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
  /** true = el strike es de referencia (el listado más cercano al precio de esa fecha), no de un contrato */
  nivelRef?: boolean;
  /** Precio de la acción en esa fecha (cierre) o el actual si la señal está vigente */
  precio: number | null;
  detalle: string;
  resalta?: Resaltado;
}

interface Props { a: Analisis; visibles: Visibles | null; resaltado: Resaltado | null; onResaltar: (r: Resaltado | null) => void }

const TIPO_CAL: Record<string, string> = { RESULTADOS: 'Resultados', FOMC: 'FOMC', OPEX: 'Vencimiento', EX_DIVIDENDO: 'Ex-dividendo' };

const filasDe = (a: Analisis, v: Visibles): Fila[] => {
  const filas: Fila[] = [];
  const listados = strikesListados(a.cadenas);
  const ref = (p: number) => strikeReferencia(p, listados);

  for (const c of v.cruces) {
    const vela = a.velas[c.idx];
    if (!vela) continue;
    filas.push({
      clave: `cruce-${c.idx}`, fecha: vela.fecha, core: 'tendencia', senal: c.tipo, tono: c.tipo === 'COMPRA' ? 'up' : 'down',
      nivel: ref(c.precio), nivelRef: true, precio: c.precio, detalle: c.motivo, resalta: { tipo: 'cruce', idx: c.idx },
    });
  }

  // Indicadores: las señales con fecha (RSI y MACD) y, vigentes hoy, el valor actual de RSI, MACD y ATR
  const TXT_IND: Record<string, string> = { RSI_SOBRECOMPRA: 'RSI sobrecompra', RSI_SOBREVENTA: 'RSI sobreventa', MACD_ALCISTA: 'MACD alcista', MACD_BAJISTA: 'MACD bajista' };
  for (const s of v.senalesInd) {
    const vela = a.velas[s.idx];
    if (!vela) continue;
    filas.push({
      clave: `ind-${s.idx}-${s.tipo}`, fecha: vela.fecha, core: 'indicadores', senal: TXT_IND[s.tipo], tono: s.tipo === 'RSI_SOBREVENTA' || s.tipo === 'MACD_ALCISTA' ? 'up' : 'down',
      nivel: ref(s.precio), nivelRef: true, precio: s.precio, detalle: s.motivo, resalta: { tipo: 'indicador', idx: s.idx },
    });
  }
  // Confluencias: el cruce de medias y una señal de RSI o MACD en la misma dirección, a pocas velas de distancia
  for (const k of v.confluencias) {
    const vela = a.velas[k.idx];
    if (!vela) continue;
    filas.push({
      clave: `conf-${k.idx}`, fecha: vela.fecha, core: 'confluencia', senal: `${k.tipo} ${k.fuerza === 2 ? 'muy reforzada' : 'reforzada'}`, tono: k.tipo === 'COMPRA' ? 'up' : 'down',
      nivel: ref(k.precio), nivelRef: true, precio: k.precio, detalle: `${k.motivo}${k.fuerza === 2 ? ' · coinciden RSI y MACD' : ''}`, resalta: { tipo: 'cruce', idx: k.idx },
    });
  }
  for (const n of v.sr) {
    const dist = ((n.precio / a.spot) - 1) * 100;
    filas.push({
      clave: `sr-${n.tipo}-${n.precio}`, fecha: null, core: 'sr', senal: n.tipo, tono: n.tipo === 'SOPORTE' ? 'up' : 'down',
      nivel: n.precio, precio: a.spot, detalle: `${n.toques} toques · fuerza ${Math.round(n.fuerza * 100)}% · ${dist >= 0 ? '+' : ''}${dist.toFixed(1)}% del precio actual`,
    });
  }

  for (const k of v.inusuales) {
    filas.push({
      clave: `act-${k.occ}`, fecha: null, core: 'actividad', senal: `${k.tipo} inusual`, tono: k.tipo === 'CALL' ? 'up' : 'down',
      nivel: k.strike, precio: a.spot,
      detalle: `vence ${k.vence} · volumen ${n0(k.volumen)} contra open interest ${n0(k.openInterest)}${k.ratio != null ? ` (${k.ratio.toFixed(1)}x)` : ''}`,
    });
  }

  v.noticias.forEach((n, i) => {
    filas.push({
      clave: `not-${i}-${n.fecha}`, fecha: n.fecha, core: 'noticias', senal: `${n.tipo.toLowerCase()} · ${n.tono.toLowerCase()}`,
      tono: n.tono === 'POSITIVO' ? 'up' : n.tono === 'NEGATIVO' ? 'down' : 'muted',
      nivel: n.idx >= 0 && a.velas[n.idx] ? ref(a.velas[n.idx].c) : null, nivelRef: true, precio: n.idx >= 0 ? a.velas[n.idx]?.c ?? null : null, detalle: `${n.titular} (impacto ${n.impacto.toLowerCase()})`,
      resalta: n.idx >= 0 ? { tipo: 'news', idx: n.idx } : undefined,
    });
  });

  for (const e of v.calendario) {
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

export default function Bitacora({ a, visibles, resaltado, onResaltar }: Props) {
  const [core, setCore] = useState<CoreBitacora | 'todos'>('todos');
  const filas = useMemo(() => (visibles ? filasDe(a, visibles) : []), [a, visibles]);
  const mostradas = core === 'todos' ? filas : filas.filter((f) => f.core === core);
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
        <span className="muted" style={{ fontSize: 11.5 }}>Muestra lo mismo que está dibujado en la gráfica: si apagas el ojito de un core o cambias 3M/6M, sus filas se ajustan. Sin fecha = vigente hoy. El strike con ≈ es de referencia: el listado más cercano al precio de esa fecha.</span>
      </div>
      {!mostradas.length
        ? <p className="muted" style={{ margin: '8px 12px 12px', fontSize: 12 }}>No hay registros de este core para {a.perfil.ticker}.</p>
        : (
          <div className="scroll-x bitacora-t">
            <table className="tbl">
              <thead><tr><th>Fecha</th><th>Core</th><th>Señal</th><th className="r">Strike / nivel</th><th className="r">Precio</th><th>Detalle</th></tr></thead>
              <tbody>
                {mostradas.map((f) => {
                  const on = f.resalta && resaltado?.tipo === f.resalta.tipo && resaltado.idx === f.resalta.idx;
                  return (
                    <tr key={f.clave} className={on ? 'hl' : ''}
                      onMouseEnter={() => { if (f.resalta) onResaltar(f.resalta); }} onMouseLeave={() => { if (f.resalta) onResaltar(null); }}>
                      <td className="num muted">{f.fecha ?? 'vigente'}</td>
                      <td className="muted">{NOMBRE[f.core]}</td>
                      <td className={f.tono}>{f.senal}</td>
                      <td className="num r" title={f.nivelRef ? 'Strike de referencia: el listado más cercano al precio de esa fecha' : undefined}>{f.nivel != null ? `${f.nivelRef ? '≈ ' : ''}${n2(f.nivel)}` : '—'}</td>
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
