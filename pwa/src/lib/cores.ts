// FIC: Los 12 cores, su lectura por empresa y su sub-puntaje (0–100) por estrategia.
// Compatibilidad = Σ(subᵢ × pesoᵢ) / Σ pesos de los cores activos → explicable línea por línea (sin caja negra).
// FIC: The 12 cores, per-company reading and per-strategy sub-score; compatibility is a transparent weighted mean.
import type { Analisis, CoreConfig, CoreDef, CoreLectura, CorePuntaje, Evaluacion, Plan, ResultadoBacktest, ResultadoMC, StrategyId } from '../types/screener';
import { fechaCorta } from './dates';
import { senalInstitucional } from './mockData';
import { limitar } from './quant';
import { backtest, construirPlan, monteCarlo, varianteRatio } from './strategies';

export const CORES: CoreDef[] = [
  { id: 'sr', nombre: 'Soportes y resistencias', grupo: 'GRAFICA', descripcion: 'Pivotes agrupados por ATR; toques = fuerza', pesoBase: 10, fuente: 'pendiente · /indicadores/niveles', estadoApi: 'PENDIENTE', color: '#8b95a7' },
  { id: 'tendencia', nombre: 'Tendencia y cruces', grupo: 'GRAFICA', descripcion: 'SMA20 vs SMA50, señales de cruce', pesoBase: 10, fuente: 'recomendadores (SMA)', estadoApi: 'PARCIAL', color: '#e3a03b' },
  { id: 'indicadores', nombre: 'Indicadores', grupo: 'GRAFICA', descripcion: 'RSI 14 · MACD 12/26/9 · ADX 14 · Bollinger 20/2', pesoBase: 8, fuente: 'GET /indicadores', estadoApi: 'API' },
  { id: 'institucional', nombre: 'Institucional', grupo: 'GRAFICA', descripcion: '13F y flujo de opciones (sweeps) en M USD', pesoBase: 8, fuente: 'pendiente · /institucional', estadoApi: 'PENDIENTE', color: '#3fb6c9' },
  { id: 'noticias', nombre: 'Noticias', grupo: 'GRAFICA', descripcion: 'Tipo de evento, tono e impacto', pesoBase: 8, fuente: 'GET /noticias', estadoApi: 'API', color: '#d9b44a' },
  { id: 'calendario', nombre: 'Calendario de eventos', grupo: 'GRAFICA', descripcion: 'Resultados, FOMC, OpEx, ex-dividendo', pesoBase: 6, fuente: 'pendiente · /calendario', estadoApi: 'PENDIENTE', color: '#9aa4b5' },
  { id: 'volatilidad', nombre: 'Volatilidad', grupo: 'EMPRESA', descripcion: 'IV vs HV20 e IV Rank', pesoBase: 12, fuente: 'POST /quant/iv', estadoApi: 'API' },
  { id: 'financiero', nombre: 'Financiero', grupo: 'EMPRESA', descripcion: 'Altman Z, Piotroski, P/E, deuda', pesoBase: 8, fuente: 'pendiente · /financiero', estadoApi: 'PENDIENTE' },
  { id: 'liquidez', nombre: 'Liquidez', grupo: 'EMPRESA', descripcion: 'Volumen en USD, spread y open interest', pesoBase: 8, fuente: 'recomendadores', estadoApi: 'PARCIAL' },
  { id: 'bs', nombre: 'Black-Scholes + griegas', grupo: 'OPCION', descripcion: 'Precio teórico y eficiencia de la estructura', pesoBase: 10, fuente: 'POST /quant/valuar', estadoApi: 'API' },
  { id: 'montecarlo', nombre: 'Monte Carlo', grupo: 'OPCION', descripcion: '4,000 trayectorias con σ = IV', pesoBase: 8, fuente: 'gamma-scalping (falta en las otras 3)', estadoApi: 'PARCIAL' },
  { id: 'backtest', nombre: 'Backtesting', grupo: 'OPCION', descripcion: 'La misma estructura en ventanas históricas', pesoBase: 4, fuente: 'gamma-scalping (falta en las otras 3)', estadoApi: 'PARCIAL' },
];

export const GRUPOS: Record<CoreDef['grupo'], string> = {
  GRAFICA: 'Se dibujan en la gráfica',
  EMPRESA: 'Filtros de la empresa',
  OPCION: 'Valuación de la opción',
};

export const configInicial = (): Record<string, CoreConfig> =>
  Object.fromEntries(CORES.map((c) => [c.id, { activo: true, peso: c.pesoBase }]));

const f2 = (x: number) => x.toFixed(2);
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const usdM = (x: number) => `${x >= 0 ? '+' : '−'}$${Math.abs(x) >= 100 ? Math.round(Math.abs(x)).toLocaleString('en-US') : Math.abs(x).toFixed(1)}M`;

/** Valor corto de cada core para la empresa (lo que se ve en el panel de cores). */
export const lecturas = (a: Analisis): CoreLectura[] => {
  const n = a.velas.length;
  const s = a.soportes[0];
  const r = a.resistencias[0];
  const ultCruce = a.cruces[a.cruces.length - 1];
  const prox = a.calendario[0];
  return [
    { id: 'sr', lectura: `S ${s ? f2(s.precio) : '—'} · R ${r ? f2(r.precio) : '—'}` },
    { id: 'tendencia', lectura: `${a.tendencia > 0.2 ? 'Alcista' : a.tendencia < -0.2 ? 'Bajista' : 'Lateral'}${ultCruce ? ` · cruce ${ultCruce.tipo === 'COMPRA' ? '↑' : '↓'} ${fechaCorta(a.velas[ultCruce.idx].fecha)}` : ''}` },
    { id: 'indicadores', lectura: `RSI ${a.rsi.toFixed(0)} · ADX ${a.adx.toFixed(0)}` },
    { id: 'institucional', lectura: `${usdM(a.flujoNetoM)} en 90 d` },
    { id: 'noticias', lectura: `${a.nivelNoticias.replace('_', ' ').toLowerCase()} · ${a.tonoNoticias > 0.2 ? 'positivo' : a.tonoNoticias < -0.2 ? 'negativo' : 'neutro'}` },
    { id: 'calendario', lectura: prox ? `${prox.tipo === 'RESULTADOS' ? 'Resultados' : prox.tipo === 'OPEX' ? 'OpEx' : prox.tipo === 'FOMC' ? 'FOMC' : 'Ex-div'} ${fechaCorta(prox.fecha)}` : '—' },
    { id: 'volatilidad', lectura: `IV ${pct(a.iv, 0)} · Rank ${a.ivRank}` },
    { id: 'financiero', lectura: `Z ${a.perfil.fundamentales.altmanZ.toFixed(1)} · F ${a.perfil.fundamentales.piotroski}/9` },
    { id: 'liquidez', lectura: `$${a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(1)}B` : `${a.volUsdM.toFixed(0)}M`}/día` },
    { id: 'bs', lectura: 'por estrategia' },
    { id: 'montecarlo', lectura: 'por estrategia' },
    { id: 'backtest', lectura: `${n} velas` },
  ];
};

// FIC: Sub-puntaje 0–100 de cada core para cada estrategia, con la razón en texto. Cada fórmula se muestra al usuario.
// FIC: 0–100 sub-score per core and strategy, with a human-readable reason and formula.
const puntajes = (a: Analisis, id: StrategyId, plan: Plan, mc: ResultadoMC, bt: ResultadoBacktest): CorePuntaje[] => {
  const p = a.posRango;
  const t = a.tendencia;
  const m = a.momentum;
  const inst = senalInstitucional(a);
  const tono = a.tonoNoticias;
  const ruido = a.nivelNoticias === 'ALTO' ? 1 : a.nivelNoticias === 'MEDIO' ? 0.6 : a.nivelNoticias === 'BAJO' ? 0.25 : 0;
  const resultadosAntes = a.diasAResultados <= plan.dteFin;
  const ratio = id === 'ratio_backspread' ? varianteRatio(a) : '';
  const S = a.soportes[0]?.precio;
  const R = a.resistencias[0]?.precio;
  const out: CorePuntaje[] = [];

  // 1. Soportes y resistencias
  const sr = {
    pmcc: { v: limitar(((R ? (R - a.spot) / a.spot : 0.08) / 0.08) * 100), r: R ? `Espacio de ${pct((R - a.spot) / a.spot)} hasta la resistencia ${f2(R)}; la call corta conviene cerca o arriba de ella.` : 'Sin resistencia cercana: espacio libre al alza.' },
    wheel: { v: limitar((1 - p) * 100), r: S ? `Precio al ${pct(p, 0)} del rango; más cerca del soporte ${f2(S)} = put con respaldo.` : 'Sin soporte claro debajo.' },
    ratio_backspread: ratio === 'RATIO'
      ? { v: limitar(100 - Math.abs(p - 0.5) * 200), r: `Ratio necesita que el precio no se dispare: posición en rango ${pct(p, 0)} (ideal 50%).` }
      : { v: limitar(p * 100), r: `Backspread quiere ruptura: precio al ${pct(p, 0)} del camino a la resistencia.` },
    gamma_scalping: { v: limitar(30 + Math.abs(p - 0.5) * 140), r: `Cerca de un extremo del rango (${pct(p, 0)}) hay más probabilidad de ruptura y movimiento.` },
  }[id];
  out.push({ id: 'sr', sub: sr.v, razon: sr.r, formula: 'posición = (precio − S) / (R − S)' });

  // 2. Tendencia y cruces
  const ten = {
    pmcc: { v: 50 + 50 * t, r: 'PMCC gana si la acción sube despacio: premia tendencia alcista.' },
    wheel: { v: limitar(65 + 45 * t), r: 'Wheel tolera lateral o alcista; castiga tendencia bajista (asignación con pérdida).' },
    ratio_backspread: ratio === 'RATIO' ? { v: 100 - 100 * Math.abs(t), r: 'Ratio prefiere mercado lateral.' } : { v: 50 + 50 * t, r: 'Backspread de calls necesita impulso al alza.' },
    gamma_scalping: { v: 40 + 60 * Math.abs(t), r: 'Gamma no depende de la dirección, sí de que se mueva.' },
  }[id];
  out.push({ id: 'tendencia', sub: limitar(ten.v), razon: `${ten.r} Tendencia = ${f2(t)} (−1 a +1).`, formula: 't = 0.75·tanh(12·(SMA20/SMA50 − 1)) ± 0.25' });

  // 3. Indicadores
  const ind = {
    pmcc: 50 + 50 * m,
    wheel: limitar(100 - a.rsi) * 0.6 + 40 * (1 - Math.abs(m)),
    ratio_backspread: ratio === 'RATIO' ? 100 - 60 * Math.abs(m) - (a.adx > 30 ? 20 : 0) : 50 + 50 * m,
    gamma_scalping: 30 + Math.min(a.adx, 50) * 1.4,
  }[id];
  out.push({ id: 'indicadores', sub: limitar(ind), razon: `RSI ${a.rsi.toFixed(1)}, histograma MACD ${a.macdHist >= 0 ? 'positivo' : 'negativo'}, ADX ${a.adx.toFixed(1)}, %B ${f2(a.bbPctB)}. Momentum = ${f2(m)}.`, formula: 'm = ½·(RSI−50)/25 + ½·tanh(MACD_hist / 0.4% precio)' });

  // 4. Institucional
  const ins = { pmcc: 50 + 50 * inst, wheel: 55 + 40 * inst, ratio_backspread: ratio === 'RATIO' ? 70 - 30 * Math.abs(inst) : 50 + 50 * inst, gamma_scalping: 40 + 60 * Math.abs(inst) }[id];
  out.push({ id: 'institucional', sub: limitar(ins), razon: `Flujo neto 90 días ${usdM(a.flujoNetoM)} (13F + sweeps). Señal = ${f2(inst)}.`, formula: 'i = ½·tanh(neto13F/800) + ½·tanh(netoSweeps/15)' });

  // 5. Noticias
  const vendeVol = id === 'wheel' || ratio === 'RATIO';
  const not = vendeVol ? 80 - 55 * ruido + 15 * tono : id === 'pmcc' ? 55 + 35 * tono - 10 * ruido : 45 + 45 * ruido;
  out.push({ id: 'noticias', sub: limitar(not), razon: `Actividad ${a.nivelNoticias.toLowerCase().replace('_', ' ')}, tono ${f2(tono)}. ${vendeVol ? 'Vender volatilidad con noticias fuertes es riesgoso.' : id === 'pmcc' ? 'Tono positivo ayuda a la LEAPS.' : 'Las noticias traen el movimiento que esta estrategia compra.'}` });

  // 6. Calendario
  const cal = vendeVol ? (resultadosAntes ? 20 : 85) : id === 'pmcc' ? (resultadosAntes ? 50 : 78) : resultadosAntes ? 88 : 45;
  out.push({ id: 'calendario', sub: cal, razon: resultadosAntes ? `Hay resultados en ${a.diasAResultados} días, antes del vencimiento (${plan.dteFin} d).` : `Los resultados (${a.diasAResultados} d) caen después del vencimiento (${plan.dteFin} d).` });

  // 7. Volatilidad
  const hvIv = a.hv20 / a.iv;
  const vol = {
    pmcc: { v: 100 - 0.7 * a.ivRank, r: `Comprar la LEAPS con IV Rank ${a.ivRank} (más bajo = más barata).` },
    wheel: { v: a.ivRank * 0.8 + 20, r: `Vender la put con IV Rank ${a.ivRank} (más alto = más prima).` },
    ratio_backspread: ratio === 'RATIO' ? { v: a.ivRank, r: `IV Rank ${a.ivRank} ≥ 50 → variante RATIO (vende volatilidad).` } : { v: 100 - a.ivRank, r: `IV Rank ${a.ivRank} < 50 → variante BACKSPREAD (compra volatilidad).` },
    gamma_scalping: { v: limitar(50 + 120 * (hvIv - 1)) * 0.6 + (100 - a.ivRank) * 0.4, r: `HV20 / IV = ${f2(hvIv)}: gana si la volatilidad realizada supera a la pagada.` },
  }[id];
  out.push({ id: 'volatilidad', sub: limitar(vol.v), razon: `${vol.r} IV ${pct(a.iv)}, HV20 ${pct(a.hv20)}.`, formula: 'IV Rank = (IV − IV mín 52s) / (IV máx − IV mín)' });

  // 8. Financiero
  const q = a.calidadFinanciera;
  const fin = id === 'wheel' || id === 'pmcc' ? q : 50 + (q - 50) * (id === 'gamma_scalping' ? 0.2 : 0.4);
  const fu = a.perfil.fundamentales;
  out.push({ id: 'financiero', sub: limitar(fin), razon: `Altman Z ${fu.altmanZ.toFixed(2)} (${fu.altmanZ < 1.81 ? 'zona de riesgo' : fu.altmanZ > 2.99 ? 'zona segura' : 'zona gris'}), Piotroski ${fu.piotroski}/9, P/E ${fu.pe}, deuda/EBITDA ${fu.deudaEbitda}. Calidad ${q.toFixed(0)}/100.`, formula: '0.35·Z + 0.30·F + 0.15·P/E + 0.20·deuda' });

  // 9. Liquidez
  const patas = plan.piernas.filter((x) => x.tipo !== 'ACCION').reduce((s, x) => s + x.cantidad, 0);
  out.push({ id: 'liquidez', sub: limitar(a.calidadLiquidez - (patas - 1) * 3), razon: `Volumen ${a.volUsdM >= 1000 ? `${(a.volUsdM / 1000).toFixed(1)} B` : `${a.volUsdM.toFixed(0)} M`} USD/día, spread de opciones ${pct(a.perfil.spreadOpciones)}, OI ${(a.perfil.oi / 1e6).toFixed(1)} M. ${patas} contratos por estructura.` });

  // 10. Black-Scholes + griegas: eficiencia de la estructura
  let bs = 50;
  let bsR = '';
  if (id === 'pmcc') {
    const ancho = plan.strikePrincipal - (plan.strikeSecundario ?? 0);
    const debito = -plan.netoPorContrato / 100;
    const colchon = (ancho - debito) / debito;
    bs = limitar((colchon / 0.4) * 100);
    bsR = `Colchón = (ancho ${f2(ancho)} − débito ${f2(debito)}) / débito = ${f2(colchon)}. LEAPS Δ ${f2(plan.piernas[0].delta)}.`;
  } else if (id === 'wheel') {
    const rend = (plan.piernas[0].prima / plan.strikePrincipal) * (365 / plan.dteFin);
    bs = limitar((rend / 0.3) * 100);
    bsR = `Rendimiento anualizado sobre colateral = ${f2(plan.piernas[0].prima)} / ${f2(plan.strikePrincipal)} × 365/${plan.dteFin} = ${pct(rend)}.`;
  } else if (id === 'ratio_backspread') {
    const credito = plan.netoPorContrato / 100;
    const perdida = typeof plan.maxPerdida === 'number' ? Math.abs(plan.maxPerdida) / 100 : plan.spot * 0.1;
    bs = limitar(50 + (credito / Math.max(perdida, 0.01)) * 150);
    bsR = `Crédito neto ${f2(credito)} contra pérdida máx ${typeof plan.maxPerdida === 'number' ? f2(perdida) : 'ilimitada'} por acción.`;
  } else {
    const necesario = -plan.netoPorContrato / 100 / plan.spot;
    const esperado = a.iv * Math.sqrt(plan.dteFin / 365);
    bs = limitar((esperado / necesario) * 60);
    bsR = `Movimiento necesario ${pct(necesario)} vs esperado σ√T ${pct(esperado)}; Γ ${plan.griegas.gamma.toFixed(2)}, Θ ${plan.griegas.theta.toFixed(0)} USD/día.`;
  }
  out.push({ id: 'bs', sub: bs, razon: bsR });

  // 11. Monte Carlo
  out.push({ id: 'montecarlo', sub: limitar(mc.probabilidad * 100), razon: `${mc.ganadoras.toLocaleString('en-US')} de ${mc.trayectorias.toLocaleString('en-US')} trayectorias terminan con ganancia; P/L promedio ${mc.plPromedio >= 0 ? '+' : ''}${mc.plPromedio.toFixed(0)} USD.`, formula: 'sub = probabilidad × 100' });

  // 12. Backtesting
  out.push({ id: 'backtest', sub: limitar(bt.acierto * 100), razon: `${bt.ganadoras} de ${bt.operaciones} ventanas de ${bt.diasHabiles} días hábiles habrían ganado (${pct(bt.acierto, 0)}).` });

  return out.map((x) => ({ ...x, sub: Number(x.sub.toFixed(1)) }));
};

// FIC: Reglas de veto (se aplican antes del ranking, igual que FR-003.4): una estrategia vetada no se recomienda.
// FIC: Veto rules applied before ranking (FR-003.4 precedent).
const vetos = (a: Analisis, id: StrategyId, plan: Plan): string[] => {
  const v: string[] = [];
  if ((id === 'wheel' || id === 'pmcc') && a.perfil.fundamentales.altmanZ < 1.81) v.push(`Altman Z ${a.perfil.fundamentales.altmanZ} < 1.81: riesgo financiero, no se recomienda quedarse con la acción.`);
  if (a.perfil.spreadOpciones > 0.1) v.push('Spread de opciones mayor a 10%: ilíquida.');
  if (id === 'wheel' && a.nivelNoticias === 'ALTO' && a.tonoNoticias < -0.2) v.push('Noticias fuertes y negativas: The Wheel se descarta (misma regla que el backend).');
  if (id === 'ratio_backspread' && varianteRatio(a) === 'RATIO' && plan.maxPerdida === 'ILIMITADA') v.push('Ratio 1×2 deja una call vendida descubierta: Alpaca la rechaza en paper. Verificar con el broker.');
  return v;
};

export interface Precalculo {
  plan: Plan;
  mc: ResultadoMC;
  backtest: ResultadoBacktest;
  puntajes: CorePuntaje[];
  vetos: string[];
}

const memo = new Map<string, Precalculo>();

/** Plan + Monte Carlo + backtest + sub-puntajes (no dependen de los pesos, se guardan en memoria). */
export const precalcular = (a: Analisis, id: StrategyId, override?: Parameters<typeof construirPlan>[2]): Precalculo => {
  // La fuente y la última vela van en la clave: al llegar las velas reales no se reusa el cálculo hecho con la demo
  const clave = `${a.perfil.ticker}|${a.fuente ?? 'DEMO'}|${a.velas[a.velas.length - 1]?.fecha}|${a.velas.length}|${id}|${JSON.stringify(override ?? {})}`;
  const g = memo.get(clave);
  if (g) return g;
  const plan = construirPlan(a, id, override);
  const mc = monteCarlo(plan);
  const bt = backtest(a, plan);
  const r = { plan, mc, backtest: bt, puntajes: puntajes(a, id, plan, mc, bt), vetos: vetos(a, id, plan) };
  memo.set(clave, r);
  return r;
};

/** Aplica los pesos y los cores activos: aquí se obtiene la compatibilidad. */
export const evaluar = (a: Analisis, id: StrategyId, config: Record<string, CoreConfig>, override?: Parameters<typeof construirPlan>[2]): Evaluacion => {
  const pre = precalcular(a, id, override);
  let sumaPesos = 0;
  let sumaPonderada = 0;
  for (const p of pre.puntajes) {
    const c = config[p.id];
    if (!c?.activo || c.peso <= 0) continue;
    sumaPesos += c.peso;
    sumaPonderada += c.peso * p.sub;
  }
  const compatibilidad = sumaPesos ? sumaPonderada / sumaPesos : 0;
  const prob = pre.mc.probabilidad;
  const estado: Evaluacion['estado'] = pre.vetos.length
    ? 'BLOQUEADA'
    : compatibilidad >= 62 && prob >= 0.5
      ? 'OPERABLE'
      : compatibilidad >= 50
        ? 'VIGILAR'
        : 'NO_RECOMENDADA';
  return {
    ticker: a.perfil.ticker, estrategia: id, plan: pre.plan, mc: pre.mc, backtest: pre.backtest, puntajes: pre.puntajes,
    compatibilidad, sumaPesos, sumaPonderada, vetos: pre.vetos, estado,
  };
};

export const QUORUM = 6;
