// FIC: Encabezado de la empresa con tabla de datos clave (estilo snapshot). / Company header with key-stats grid.
import type { Analisis } from '../types/screener';
import { fechaCorta } from '../lib/dates';
import { n2, pct } from '../lib/format';

export default function QuoteHeader({ a }: { a: Analisis }) {
  const f = a.perfil.fundamentales;
  const n = a.velas.length;
  const res = a.calendario.find((e) => e.tipo === 'RESULTADOS');
  const datos: [string, string, string?][] = [
    ['Cap.', f.capMercadoB >= 1000 ? `${(f.capMercadoB / 1000).toFixed(2)}T` : `${f.capMercadoB}B`],
    ['P/E', f.pe.toFixed(1)],
    ['Deuda/EBITDA', f.deudaEbitda.toFixed(1)],
    ['Altman Z', f.altmanZ.toFixed(2), f.altmanZ < 1.81 ? 'down' : f.altmanZ > 2.99 ? 'up' : undefined],
    ['Piotroski', `${f.piotroski}/9`],
    ['Crec. ingr.', pct(f.crecimientoIngresos)],
    ['Margen op.', pct(f.margenOperativo)],
    ['Vol. prom $', a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(2)}B` : `${a.volUsdM.toFixed(0)}M`],
    ['IV', pct(a.iv)],
    ['IV Rank', String(a.ivRank)],
    ['HV 20', pct(a.hv20)],
    ['RSI 14', a.rsi.toFixed(1), a.rsi > 70 ? 'down' : a.rsi < 30 ? 'up' : undefined],
    ['ATR 14', n2(a.atr)],
    ['SMA20', n2(a.sma20[n - 1] ?? 0), a.spot >= (a.sma20[n - 1] ?? 0) ? 'up' : 'down'],
    ['SMA50', n2(a.sma50[n - 1] ?? 0), a.spot >= (a.sma50[n - 1] ?? 0) ? 'up' : 'down'],
    ['Resultados', res ? fechaCorta(res.fecha) : '—'],
  ];
  return (
    <section className="panel quote" aria-label="Datos de la empresa">
      <div className="quote-id">
        <div className="tk"><b>{a.perfil.ticker}</b><span>{a.perfil.nombre}</span></div>
        <div className="muted" style={{ fontSize: 12 }}>{a.perfil.sector} · {a.perfil.bolsa}</div>
        <div className="px">
          <b>{n2(a.spot)}</b>
          <span className={`num ${a.cambioPct >= 0 ? 'up' : 'down'}`}>{a.cambioPct >= 0 ? '+' : ''}{n2(a.spot * a.cambioPct / (1 + a.cambioPct))} ({a.cambioPct >= 0 ? '+' : ''}{pct(a.cambioPct, 2)})</span>
        </div>
      </div>
      <div className="snap">
        {datos.map(([k, v, c]) => <div key={k}><span>{k}</span><b className={c}>{v}</b></div>)}
      </div>
    </section>
  );
}
