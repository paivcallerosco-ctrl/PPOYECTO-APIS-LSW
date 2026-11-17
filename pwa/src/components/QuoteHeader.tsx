// FIC: Encabezado de la empresa con sus datos clave, todos reales: precios de Alpaca, IV de su cadena de opciones (y su
// IV Rank cuando ya hay 20 días de historia), fundamentales de los reportes anuales a la SEC y el próximo evento.
// Si un dato no llegó se muestra "—" y abajo se dice por qué; nunca se rellena con un valor inventado.
// FIC: Company header with real data only (Alpaca prices/IV, SEC fundamentals).
import type { Analisis } from '../types/screener';
import { fechaCorta } from '../lib/dates';
import { nombreBroker } from '../broker/broker';
import { n2, pct } from '../lib/format';

const capTxt = (x: number) => (x >= 1e12 ? `${(x / 1e12).toFixed(2)}T` : x >= 1e9 ? `${(x / 1e9).toFixed(0)}B` : `${(x / 1e6).toFixed(0)}M`);

export default function QuoteHeader({ a, errorFinanciero, cargandoExtras }: { a: Analisis; errorFinanciero?: string | null; cargandoExtras?: boolean }) {
  const n = a.velas.length;
  const conIv = a.ivFuente === 'ALPACA';
  const f = a.financiero;
  const prox = a.calendario.find((e) => e.tipo === 'RESULTADOS') ?? a.calendario.find((e) => e.tipo === 'EX_DIVIDENDO');
  const guion = '—';
  const datos: [string, string, string?, string?][] = [
    ['Cap.', f?.capMercado != null ? capTxt(f.capMercado) : guion, undefined, 'Valor de mercado: precio × acciones en circulación (reporte a la SEC)'],
    ['P/E', f?.pe != null ? f.pe.toFixed(1) : guion, undefined, 'Precio entre la utilidad por acción del último año fiscal'],
    ['Deuda/EBITDA', f?.deudaEbitda != null ? f.deudaEbitda.toFixed(1) : guion, undefined, 'Deuda total entre la utilidad operativa + depreciación del último año fiscal'],
    ['Altman Z', f?.altmanZ != null ? f.altmanZ.toFixed(2) : guion, f?.altmanZona === 'RIESGO' ? 'down' : f?.altmanZona === 'SEGURA' ? 'up' : undefined, 'Menos de 1.81 = riesgo de quiebra; más de 2.99 = zona segura'],
    ['Piotroski', f ? `${f.piotroski}/${f.piotroskiEvaluados}` : guion, undefined, '9 pruebas de salud financiera contra el año anterior (1 punto cada una)'],
    ['Crec. ingr.', f?.crecIngresos != null ? pct(f.crecIngresos) : guion, f?.crecIngresos != null ? (f.crecIngresos >= 0 ? 'up' : 'down') : undefined, 'Crecimiento de las ventas contra el año fiscal anterior'],
    ['Margen op.', f?.margenOperativo != null ? pct(f.margenOperativo) : guion, undefined, 'Utilidad operativa entre ventas'],
    ['Vol. prom $', a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(2)}B` : `${a.volUsdM.toFixed(0)}M`, undefined, 'Volumen promedio de 20 días en dólares'],
    conIv
      ? ['IV', pct(a.iv), undefined, `Volatilidad implícita: promedio de las opciones en el dinero que vencen el ${a.ivVencimiento ? fechaCorta(a.ivVencimiento) : guion}`]
      : ['IV', guion, undefined, 'Hoy no hubo cotizaciones de opciones; los cálculos usan la HV20 en su lugar'],
    a.ivRank != null
      ? ['IV Rank', a.ivRank.toFixed(0), a.ivRank >= 66 ? 'down' : a.ivRank <= 33 ? 'up' : undefined, `Dónde está la IV de hoy entre la mínima y la máxima de ${a.ivDiasHistoria} días guardados (0 a 100)`]
      : ['IV / HV', conIv ? a.primaVol.toFixed(2) : guion, conIv ? (a.primaVol >= 1.2 ? 'down' : a.primaVol <= 0.9 ? 'up' : undefined) : undefined, `Más de 1 = las opciones cuestan más de lo que se mueve la acción. El IV Rank aparece con 20 días de historia (van ${a.ivDiasHistoria}).`],
    ['HV 20', pct(a.hv20), undefined, 'Volatilidad histórica: cuánto se movió la acción en los últimos 20 días (anualizada)'],
    ['RSI 14', a.rsi.toFixed(1), a.rsi > 70 ? 'down' : a.rsi < 30 ? 'up' : undefined],
    ['ATR 14', n2(a.atr), undefined, 'Rango promedio diario de 14 días, en dólares'],
    ['SMA20', n2(a.sma20[n - 1] ?? 0), a.spot >= (a.sma20[n - 1] ?? 0) ? 'up' : 'down'],
    ['SMA50', n2(a.sma50[n - 1] ?? 0), a.spot >= (a.sma50[n - 1] ?? 0) ? 'up' : 'down'],
    [prox?.tipo === 'EX_DIVIDENDO' ? 'Ex-dividendo' : 'Resultados', prox ? fechaCorta(prox.fecha) : guion, undefined, prox ? prox.etiqueta : 'Próximo evento de la empresa (sin fecha publicada)'],
  ];
  const notas = [
    `Precios, volumen e indicadores: ${nombreBroker()}.`,
    conIv ? `IV: cadena de opciones de ${nombreBroker()} (vence ${fechaCorta(a.ivVencimiento!)}).` : 'IV: sin cotizaciones hoy, se usa la HV20.',
    f ? `Fundamentales: reporte anual a la SEC al ${fechaCorta(f.fechaReporte)}.` : cargandoExtras ? 'Cargando fundamentales, calendario y actividad de opciones…' : `Fundamentales no disponibles${errorFinanciero ? `: ${errorFinanciero}` : '.'}`,
  ];
  return (
    <section className="panel quote" aria-label="Datos de la empresa">
      <div className="quote-id">
        <div className="tk"><b>{a.perfil.ticker}</b><span>{a.perfil.nombre !== a.perfil.ticker ? a.perfil.nombre : ''}</span></div>
        {a.perfil.sector && <div className="muted" style={{ fontSize: 12 }}>{a.perfil.sector}</div>}
        <div className="px">
          <b>{n2(a.spot)}</b>
          <span className={`num ${a.cambioPct >= 0 ? 'up' : 'down'}`}>{a.cambioPct >= 0 ? '+' : ''}{n2(a.spot * a.cambioPct / (1 + a.cambioPct))} ({a.cambioPct >= 0 ? '+' : ''}{pct(a.cambioPct, 2)})</span>
        </div>
      </div>
      <div className="snap">
        {datos.map(([k, v, c, t]) => <div key={k} title={t}><span>{k}</span><b className={c}>{v}</b></div>)}
      </div>
      <p className="muted" style={{ fontSize: 11, margin: '6px 2px 0', gridColumn: '1 / -1' }}>{notas.join(' ')}</p>
    </section>
  );
}
