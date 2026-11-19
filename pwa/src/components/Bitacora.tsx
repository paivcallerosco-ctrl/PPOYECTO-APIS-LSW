// FIC: Bitácora de señales: todo lo que el código detectó sobre la empresa, en una sola tabla desplegable, para que lo que
// hace el programa no sea invisible: en qué fecha, en qué strike o nivel y a qué precio se da cada señal.
// Junta lo que ya se calcula (cruces de medias, soportes y resistencias, actividad inusual de opciones, noticias y
// calendario); no calcula nada nuevo. Al pasar el mouse por un cruce o una noticia se resalta en la gráfica.
// FIC: Signal log: one collapsible table with the date, strike/level and price of every signal the code detected.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Analisis } from '../types/screener';
import type { Resaltado, Visibles } from './CandleChart';
import { n0, n2 } from '../lib/format';
import { detalleRazones, etiquetaFuente } from '../lib/actividad';
import { strikeReferencia, strikesListados } from '../lib/strikes';
import { getContratosHistoricos, type ContratoSenal } from '../services/screenerApi';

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

/** Señales con fecha y dirección (compra/venta) a las que se les busca su contrato exacto */
const CORES_CON_CONTRATO: CoreBitacora[] = ['tendencia', 'indicadores', 'confluencia'];
const claveContrato = (f: Fila) => `${f.fecha}|${f.tono === 'up' ? 'compra' : 'venta'}|${(f.precio ?? 0).toFixed(2)}`;
const LOTE = 20;
const MAX_CONSULTAS = 40;
/** Lo ya consultado se guarda por ticker mientras la página siga abierta (las señales pasadas no cambian) */
const memoria = new Map<string, ContratoSenal>();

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
      nivel: ref(c.precio), nivelRef: true, precio: c.precio, detalle: `${c.motivo} · SMA20 ${a.sma20[c.idx] != null ? n2(a.sma20[c.idx]!) : '—'} · SMA50 ${a.sma50[c.idx] != null ? n2(a.sma50[c.idx]!) : '—'}`, resalta: { tipo: 'cruce', idx: c.idx },
    });
  }

  // Indicadores: las señales con fecha (RSI y MACD) y, vigentes hoy, el valor actual de RSI, MACD y ATR
  const TXT_IND: Record<string, string> = { RSI_SOBRECOMPRA: 'RSI sobrecompra · venta', RSI_SOBREVENTA: 'RSI sobreventa · compra', MACD_ALCISTA: 'MACD alcista · compra', MACD_BAJISTA: 'MACD bajista · venta' };
  for (const s of v.senalesInd) {
    const vela = a.velas[s.idx];
    if (!vela) continue;
    filas.push({
      clave: `ind-${s.idx}-${s.tipo}`, fecha: vela.fecha, core: 'indicadores', senal: TXT_IND[s.tipo], tono: s.tipo === 'RSI_SOBREVENTA' || s.tipo === 'MACD_ALCISTA' ? 'up' : 'down',
      nivel: ref(s.precio), nivelRef: true, precio: s.precio, detalle: s.tipo.startsWith('MACD') ? `${s.motivo} (histograma ${s.valor.toFixed(2)})` : s.motivo, resalta: { tipo: 'indicador', idx: s.idx },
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
      detalle: `vence ${k.vence} · volumen ${n0(k.volumen)} · por qué:${detalleRazones(k, a.velas).map((r) => `${r.texto} [${etiquetaFuente(r.fuente)}]`).join('; ')}`,
    });
  }

  // Gaps ≥ 2%: evento inusual de PRECIO (lo pidió el profesor); misma lista que dibuja la gráfica
  for (const g of v.gaps ?? []) {
    const alcista = g.tipo === 'ALCISTA';
    filas.push({
      clave: `gap-${g.fecha}`, fecha: g.fecha, core: 'actividad', senal: `Gap ${alcista ? '↑' : '↓'} ${alcista ? '+' : '−'}${(Math.abs(g.pct) * 100).toFixed(1)}%`,
      tono: alcista ? 'up' : 'down', nivel: null, precio: g.apertura,
      detalle: `evento inusual de precio: cierre anterior ${n2(g.cierrePrevio)} → apertura ${n2(g.apertura)} · ${g.rellenado ? `rellenado el ${g.rellenado}` : 'sigue abierto'}`,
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

  // Contrato exacto de cada señal: solo se pide al abrir la bitácora (son llamadas a Alpaca) y con lo que se ve en la gráfica
  const [abierta, setAbierta] = useState(false);
  const [contratos, setContratos] = useState<Record<string, ContratoSenal>>({});
  const [buscando, setBuscando] = useState(false);
  const ticker = a.perfil.ticker;
  const elegibles = useMemo(() => {
    const vistos = new Set<string>();
    return filas.filter((f) => CORES_CON_CONTRATO.includes(f.core) && f.fecha && f.precio != null && f.tono !== 'muted')
      .filter((f) => { const k = claveContrato(f); if (vistos.has(k)) return false; vistos.add(k); return true; });
  }, [filas]);
  const idPeticion = useRef(0);

  useEffect(() => {
    if (!abierta || !elegibles.length) return;
    const miId = ++idPeticion.current;
    const ctrl = new AbortController();
    const pend = elegibles.filter((f) => !memoria.has(`${ticker}|${claveContrato(f)}`)).slice(0, MAX_CONSULTAS);
    const desdeMemoria = () => {
      const m: Record<string, ContratoSenal> = {};
      for (const f of elegibles) { const c = memoria.get(`${ticker}|${claveContrato(f)}`); if (c) m[claveContrato(f)] = c; }
      return m;
    };
    setContratos(desdeMemoria());
    if (!pend.length) { setBuscando(false); return; }
    setBuscando(true);
    (async () => {
      for (let i = 0; i < pend.length; i += LOTE) {
        const lote = pend.slice(i, i + LOTE);
        try {
          const r = await getContratosHistoricos(ticker, lote.map((f) => ({ fecha: f.fecha as string, tipo: f.tono === 'up' ? 'compra' : 'venta', precio: f.precio as number })), ctrl.signal);
          r.forEach((c) => memoria.set(`${ticker}|${c.fecha}|${c.tipo}|${c.precio.toFixed(2)}`, c));
        } catch { break; /* sin contrato: esas filas se quedan con strike ≈ */ }
        if (miId !== idPeticion.current) return;
        setContratos(desdeMemoria());
      }
      if (miId === idPeticion.current) setBuscando(false);
    })();
    return () => ctrl.abort();
  }, [abierta, elegibles, ticker]);

  return (
    <details className="panel bitacora" onToggle={(ev) => setAbierta((ev.currentTarget as HTMLDetailsElement).open)}>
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
        <span className="muted" style={{ fontSize: 11.5 }}>Muestra lo mismo que está dibujado en la gráfica: si apagas el ojito de un core o cambias 3M/6M, sus filas se ajustan. Sin fecha = vigente hoy. Las compras y ventas desde feb 2024 traen su contrato exacto (CALL en compra, PUT en venta) con la prima real de ese día; el strike con ≈ es de referencia.{buscando ? ' Buscando contratos…' : ''}</span>
      </div>
      {!mostradas.length
        ? <p className="muted" style={{ margin: '8px 12px 12px', fontSize: 12 }}>No hay registros de este core para {a.perfil.ticker}.</p>
        : (
          <div className="scroll-x bitacora-t">
            <table className="tbl">
              <thead><tr><th>Fecha</th><th>Core</th><th>Señal</th><th className="r">Strike / nivel</th><th className="r">Prima</th><th className="r">Precio</th><th>Detalle</th></tr></thead>
              <tbody>
                {mostradas.map((f) => {
                  const ct = f.fecha && f.precio != null && f.tono !== 'muted' ? contratos[claveContrato(f)] : undefined;
                  const exacto = ct?.exacto && ct.strike != null ? ct : null;
                  const on = f.resalta && resaltado?.tipo === f.resalta.tipo && resaltado.idx === f.resalta.idx;
                  return (
                    <tr key={f.clave} className={on ? 'hl' : ''}
                      onMouseEnter={() => { if (f.resalta) onResaltar(f.resalta); }} onMouseLeave={() => { if (f.resalta) onResaltar(null); }}>
                      <td className="num muted">{f.fecha ?? 'vigente'}</td>
                      <td className="muted">{NOMBRE[f.core]}</td>
                      <td className={f.tono}>{f.senal}</td>
                      <td className="num r" title={exacto ? `Contrato ${exacto.simbolo} · vence ${exacto.vencimiento}` : f.nivelRef ? 'Strike de referencia: el listado más cercano al precio de esa fecha' : undefined}>
                        {exacto ? `${n2(exacto.strike as number)} ${exacto.tipo_opcion === 'put' ? 'P' : 'C'}` : f.nivel != null ? `${f.nivelRef ? '≈ ' : ''}${n2(f.nivel)}` : '—'}
                      </td>
                      <td className="num r" title={exacto?.fecha_prima ? `Cierre del contrato el ${exacto.fecha_prima}` : undefined}>{exacto?.prima != null ? n2(exacto.prima) : '—'}</td>
                      <td className="num r">{f.precio != null ? n2(f.precio) : '—'}</td>
                      <td className="t">{f.detalle}{exacto ? ` · Contrato ${exacto.simbolo} (vence ${exacto.vencimiento}${exacto.prima == null ? ', no operó ese día' : ''})` : ''}</td>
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
