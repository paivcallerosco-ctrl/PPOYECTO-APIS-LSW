// FIC: Construcción de cada estrategia con la CADENA REAL de Alpaca (strike listado más cercano al delta objetivo, precio
// medio bid/ask, griegas e IV de Alpaca; sin cotización se marca y no se puede mandar), P/L al vencimiento más cercano,
// Monte Carlo sembrado y backtest histórico. Reglas idénticas a CLAUDE.md del backend (sección F5).
// FIC: Strategy builders, P/L at nearest expiry, seeded Monte Carlo and historical backtest (backend F5 rules).
import type { Analisis, Contrato, Griegas, Pierna, Plan, PlanInput, ResultadoBacktest, ResultadoMC, StrategyId } from '../types/screener';
import { diasEntre, vencimientos } from './dates';
import { blackScholes, strikePorDelta, TASA } from './quant';
import { generador, normal, semillaDe } from './random';

export const ESTRATEGIAS: { id: StrategyId; nombre: string; corto: string; color: string; descripcion: string }[] = [
  { id: 'pmcc', nombre: 'PMCC / LEAPS', corto: 'PMCC', color: '#4c9be8', descripcion: 'Compra call LEAPS Δ≈0.80 + vende call corta Δ≈0.30' },
  { id: 'wheel', nombre: 'The Wheel', corto: 'Wheel', color: '#2fb380', descripcion: 'Vende put en efectivo Δ≈0.30; si asignan, calls cubiertas' },
  { id: 'ratio_backspread', nombre: 'Ratio / Backspread', corto: 'Ratio', color: '#e3a03b', descripcion: 'Calls 1×2: ratio con IV alta, backspread con IV baja' },
  { id: 'gamma_scalping', nombre: 'Gamma Scalping', corto: 'Gamma', color: '#c678dd', descripcion: 'Straddle ATM comprado + acciones delta-neutral' },
];

export const nombreEstrategia = (id: StrategyId) => ESTRATEGIAS.find((e) => e.id === id)!.nombre;
export const colorEstrategia = (id: StrategyId) => ESTRATEGIAS.find((e) => e.id === id)!.color;

/**
 * Qué tan caras están las opciones, 0–100, con datos reales. Si ya hay IV Rank (20+ días de historia guardada) se usa;
 * si no, la prima de volatilidad IV / HV20: 0.90 o menos → 0 (baratas), 1.05 → 50 (normal), 1.20 o más → 100 (caras).
 */
export const nivelVol = (a: Analisis) => (a.ivRank != null ? a.ivRank : Math.max(0, Math.min(100, ((a.primaVol - 0.9) / (1.2 - 0.9)) * 100)));

/** RATIO (vende volatilidad) si las opciones están caras (IV/HV20 ≥ 1.05); si no, BACKSPREAD (compra volatilidad). */
export const varianteRatio = (a: Analisis) => (nivelVol(a) >= 50 ? 'RATIO' : 'BACKSPREAD');

/** Valores sugeridos para el panel operativo (se precargan al elegir una recomendación). */
export const inputSugerido = (a: Analisis, id: StrategyId): PlanInput => {
  const hoy = a.velas[a.velas.length - 1].fecha;
  const { mensuales } = vencimientos(hoy);
  const conDte = (min: number) => mensuales.find((v) => diasEntre(hoy, v) >= min) ?? mensuales[mensuales.length - 1];
  const largo = id === 'gamma_scalping' || (id === 'ratio_backspread' && varianteRatio(a) === 'BACKSPREAD');
  const deltaObjetivo = id === 'gamma_scalping' ? 0.5 : id === 'ratio_backspread' ? (varianteRatio(a) === 'RATIO' ? 0.25 : 0.3) : 0.3;
  return { deltaObjetivo, vence: conDte(largo ? 45 : 25), fechaInicio: hoy, contratos: 1 };
};

const cotizado = (c: Contrato) => c.bid != null && c.ask != null && c.bid > 0 && c.ask >= c.bid && c.prima != null && c.prima > 0 && c.delta != null;

/**
 * Contrato real de la cadena (con bid y ask) cuyo |delta| de Alpaca queda más cerca del objetivo.
 * `filtro` limita los candidatos (por ejemplo, strikes arriba de la LEAPS); `minimo` exige |delta| ≥ ese valor si hay alguno.
 */
export const contratoPorDelta = (cadena: Contrato[] | undefined, tipo: 'CALL' | 'PUT', objetivo: number, filtro: (c: Contrato) => boolean = () => true, minimo?: number): Contrato | null => {
  let cands = (cadena ?? []).filter((c) => c.tipo === tipo && cotizado(c) && filtro(c));
  if (minimo != null && cands.some((c) => Math.abs(c.delta!) >= minimo)) cands = cands.filter((c) => Math.abs(c.delta!) >= minimo);
  let mejor: Contrato | null = null;
  for (const c of cands) if (!mejor || Math.abs(Math.abs(c.delta!) - objetivo) < Math.abs(Math.abs(mejor.delta!) - objetivo)) mejor = c;
  return mejor;
};

/** Contrato real de ese strike exacto (con bid y ask), o null si no existe o no tiene cotización. */
export const contratoPorStrike = (cadena: Contrato[] | undefined, tipo: 'CALL' | 'PUT', strike: number): Contrato | null =>
  (cadena ?? []).find((c) => c.tipo === tipo && Math.abs(c.strike - strike) < 1e-6 && cotizado(c)) ?? null;

const piernaReal = (accion: Pierna['accion'], c: Contrato, hoy: string, ivRespaldo: number, cantidad = 1): Pierna => ({
  accion, tipo: c.tipo, strike: c.strike, cantidad, prima: c.prima!, vence: c.vence, dte: diasEntre(hoy, c.vence),
  delta: c.delta!, gamma: c.gamma ?? 0, theta: c.theta ?? 0, vega: c.vega ?? 0, iv: c.iv ?? ivRespaldo, cotizada: true, occ: c.occ,
});

// Sin cotización (la cadena no llegó o el strike no existe): se calcula con Black-Scholes y se marca cotizada = false
const piernaModelo = (accion: Pierna['accion'], tipo: 'CALL' | 'PUT', S: number, K: number, vence: string, hoy: string, iv: number, cantidad = 1): Pierna => {
  const dte = diasEntre(hoy, vence);
  const r = blackScholes(tipo, S, K, dte / 365, iv);
  return { accion, tipo, strike: K, cantidad, prima: r.precio, vence, dte, delta: r.delta, gamma: r.gamma, theta: r.theta, vega: r.vega, iv, cotizada: false };
};

const signo = (p: Pierna) => (p.accion === 'COMPRA' ? 1 : -1);

export const construirPlan = (a: Analisis, id: StrategyId, override: Partial<PlanInput> = {}): Plan => {
  const input: PlanInput = { ...inputSugerido(a, id), ...override };
  const S = a.spot;
  const iv = a.iv;
  const hoy = a.velas[a.velas.length - 1].fecha;
  const { leaps } = vencimientos(hoy);
  const faltan = new Set<string>();
  const cadena = (vence: string) => {
    const c = a.cadenas[vence];
    if (!c) faltan.add(vence);
    return c;
  };

  /** Pata: el contrato real (por strike fijo o por delta); si no hay, Black-Scholes marcado como no cotizado. */
  const pata = (accion: Pierna['accion'], tipo: 'CALL' | 'PUT', vence: string, opc: { strike?: number; delta?: number; filtro?: (c: Contrato) => boolean; minimo?: number }, cantidad = 1): Pierna => {
    const cad = cadena(vence);
    const c = opc.strike != null ? contratoPorStrike(cad, tipo, opc.strike) : contratoPorDelta(cad, tipo, opc.delta ?? 0.5, opc.filtro, opc.minimo);
    if (c) return piernaReal(accion, c, hoy, iv, cantidad);
    const K = opc.strike ?? strikePorDelta(tipo, S, diasEntre(hoy, vence) / 365, iv, opc.delta ?? 0.5);
    return piernaModelo(accion, tipo, S, K, vence, hoy, iv, cantidad);
  };

  const piernas: Pierna[] = [];
  let variante = '';
  let kPrincipal = 0;
  let kSecundario: number | null = null;

  if (id === 'pmcc') {
    variante = 'LEAPS + call corta';
    // LEAPS en el dinero: Δ ≥ 0.80 y a más de un año; la corta fuera del dinero, arriba de la LEAPS
    const larga = pata('COMPRA', 'CALL', input.venceLargo ?? leaps, input.strikeSecundario != null ? { strike: input.strikeSecundario } : { delta: 0.8, minimo: 0.8 });
    kSecundario = larga.strike;
    // Regla PMCC: K_corta − K_LEAPS > débito neto (si no, al subir la acción se pierde). Entre las calls que la cumplen,
    // la de delta más cercano al objetivo; si ninguna la cumple, la de delta más cercano (y el veto lo avisa).
    const cumple = (c: Contrato) => c.strike > larga.strike && c.strike - larga.strike > larga.prima - (c.prima ?? 0);
    const hayQueCumple = !!contratoPorDelta(a.cadenas[input.vence], 'CALL', input.deltaObjetivo, cumple);
    const corta = pata('VENTA', 'CALL', input.vence, input.strikePrincipal != null ? { strike: input.strikePrincipal } : { delta: input.deltaObjetivo, filtro: hayQueCumple ? cumple : (c) => c.strike > larga.strike });
    kPrincipal = corta.strike;
    piernas.push(larga, corta);
  } else if (id === 'wheel') {
    variante = 'Fase 1 · put en efectivo';
    const put = pata('VENTA', 'PUT', input.vence, input.strikePrincipal != null ? { strike: input.strikePrincipal } : { delta: input.deltaObjetivo, filtro: (c) => c.strike < S });
    kPrincipal = put.strike;
    piernas.push(put);
  } else if (id === 'ratio_backspread') {
    variante = input.variante ?? varianteRatio(a);
    // Calls con K1 < K2. K2 = la pata ×2 por delta objetivo; K1 = cerca del dinero (Δ ≈ 0.50) y abajo de K2
    const k2 = pata('COMPRA', 'CALL', input.vence, input.strikePrincipal != null ? { strike: input.strikePrincipal } : { delta: input.deltaObjetivo });
    const k1 = pata('COMPRA', 'CALL', input.vence, input.strikeSecundario != null ? { strike: input.strikeSecundario } : { delta: 0.5, filtro: (c) => c.strike < k2.strike });
    kPrincipal = k2.strike;
    kSecundario = k1.strike;
    if (variante === 'RATIO') piernas.push({ ...k1, accion: 'COMPRA', cantidad: 1 }, { ...k2, accion: 'VENTA', cantidad: 2 });
    else piernas.push({ ...k1, accion: 'VENTA', cantidad: 1 }, { ...k2, accion: 'COMPRA', cantidad: 2 });
  } else {
    variante = 'Straddle ATM + cobertura';
    const call = pata('COMPRA', 'CALL', input.vence, input.strikePrincipal != null ? { strike: input.strikePrincipal } : { delta: input.deltaObjetivo });
    kPrincipal = call.strike;
    piernas.push(call, pata('COMPRA', 'PUT', input.vence, { strike: call.strike }));
  }

  // FIC: Gamma scalping: acciones = −(Δ neta por acción × 100 × contratos), en enteros.
  // FIC: Gamma scalping hedge: shares = −(net delta × 100 × contracts), rounded.
  let accionesCobertura = 0;
  if (id === 'gamma_scalping') {
    const deltaNeta = piernas.reduce((s, p) => s + signo(p) * p.cantidad * p.delta, 0);
    accionesCobertura = -Math.round(deltaNeta * 100 * input.contratos);
    if (accionesCobertura !== 0) {
      piernas.push({ accion: accionesCobertura > 0 ? 'COMPRA' : 'VENTA', tipo: 'ACCION', strike: S, cantidad: Math.abs(accionesCobertura) / input.contratos, prima: 0, vence: input.vence, dte: 0, delta: 1, gamma: 0, theta: 0, vega: 0, iv, cotizada: true });
    }
  }

  const opciones = piernas.filter((p) => p.tipo !== 'ACCION');
  const fechaFin = opciones.map((p) => p.vence).sort()[0];
  const dteFin = diasEntre(hoy, fechaFin);
  const c = input.contratos;

  // FIC: P/L al vencimiento más cercano: la pata que vence vale su intrínseco; las demás se valúan con Black-Scholes.
  // FIC: P/L at nearest expiry: expiring legs at intrinsic, the rest via Black-Scholes with remaining time.
  const plEn = (precio: number): number =>
    piernas.reduce((s, p) => {
      if (p.tipo === 'ACCION') return s + signo(p) * p.cantidad * c * (precio - p.strike);
      const resto = (p.dte - dteFin) / 365;
      const valor = blackScholes(p.tipo, precio, p.strike, resto, p.iv).precio;
      return s + signo(p) * p.cantidad * c * 100 * (valor - p.prima);
    }, 0);

  const grilla: number[] = [];
  for (let k = 0; k <= 600; k++) grilla.push(S * (0.2 + (2.3 * k) / 600));
  const pls = grilla.map(plEn);
  const pendienteFinal = piernas.filter((p) => p.tipo === 'CALL').reduce((s, p) => s + signo(p) * p.cantidad, 0) + (accionesCobertura / 100 / c || 0);
  const maxGanancia: Plan['maxGanancia'] = pendienteFinal > 0.001 ? 'ILIMITADA' : Math.max(...pls);
  const maxPerdida: Plan['maxPerdida'] = pendienteFinal < -0.001 ? 'ILIMITADA' : Math.min(...pls, 0);

  const breakevens: number[] = [];
  const zonasGanancia: [number, number][] = [];
  let inicioZona: number | null = pls[0] > 0 ? grilla[0] : null;
  for (let k = 1; k < grilla.length; k++) {
    if ((pls[k - 1] <= 0 && pls[k] > 0) || (pls[k - 1] > 0 && pls[k] <= 0)) {
      const x = grilla[k - 1] + ((grilla[k] - grilla[k - 1]) * -pls[k - 1]) / (pls[k] - pls[k - 1]);
      if (x > S * 0.3 && x < S * 2.2) breakevens.push(x);
      if (pls[k] > 0) inicioZona = x;
      else if (inicioZona != null) {
        zonasGanancia.push([inicioZona, x]);
        inicioZona = null;
      }
    }
  }
  if (inicioZona != null) zonasGanancia.push([inicioZona, grilla[grilla.length - 1]]);

  const griegas: Griegas = piernas.reduce(
    (g, p) => {
      const m = signo(p) * p.cantidad * c * (p.tipo === 'ACCION' ? 1 : 100);
      return { delta: g.delta + m * p.delta, gamma: g.gamma + m * p.gamma, theta: g.theta + m * p.theta, vega: g.vega + m * p.vega };
    },
    { delta: 0, gamma: 0, theta: 0, vega: 0 },
  );

  const netoPorContrato = opciones.reduce((s, p) => s - signo(p) * p.cantidad * p.prima * 100, 0);
  const principal = piernas.find((p) => p.strike === kPrincipal && p.tipo !== 'ACCION') ?? opciones[0];

  return {
    estrategia: id, variante, ticker: a.perfil.ticker, hoy, spot: S, iv, input, piernas,
    fechaInicio: input.fechaInicio, fechaFin, dteFin,
    strikePrincipal: kPrincipal, strikeSecundario: kSecundario, deltaPrincipal: principal.delta,
    netoPorContrato, maxGanancia, maxPerdida, breakevens, zonasGanancia, griegas, accionesCobertura, plEn,
    cotizado: opciones.every((p) => p.cotizada), faltanCadenas: [...faltan],
  };
};

export const TRAYECTORIAS = 4000;

// FIC: Monte Carlo: S_T = S·exp((r − σ²/2)T + σ√T·Z), σ = IV, semilla = ticker + estrategia (reproducible).
// FIC: Monte Carlo with GBM, σ = IV, seeded by ticker + strategy.
export const monteCarlo = (plan: Plan): ResultadoMC => {
  const rand = generador(semillaDe(plan.ticker + plan.estrategia, 99));
  const T = plan.dteFin / 365;
  const drift = (TASA - 0.5 * plan.iv * plan.iv) * T;
  const vol = plan.iv * Math.sqrt(T);
  let ganadoras = 0;
  let suma = 0;
  for (let k = 0; k < TRAYECTORIAS; k++) {
    const pl = plan.plEn(plan.spot * Math.exp(drift + vol * normal(rand)));
    if (pl > 0) ganadoras++;
    suma += pl;
  }
  return { trayectorias: TRAYECTORIAS, ganadoras, probabilidad: ganadoras / TRAYECTORIAS, plPromedio: suma / TRAYECTORIAS };
};

// FIC: Backtest: misma estructura (mismo moneyness) aplicada a cada ventana histórica de h días hábiles, cada 3 días.
// Aproximación: usa las primas de hoy; sirve para ver si el movimiento típico de la acción favorece a la estrategia.
// FIC: Backtest applies today's structure to historical h-day moves (moneyness-preserving approximation).
export const backtest = (a: Analisis, plan: Plan): ResultadoBacktest => {
  const cierres = a.velas.map((v) => v.c);
  const h = Math.min(45, Math.max(5, Math.round((plan.dteFin * 252) / 365)));
  let operaciones = 0;
  let ganadoras = 0;
  for (let i = 0; i + h < cierres.length; i += 3) {
    operaciones++;
    if (plan.plEn(plan.spot * (cierres[i + h] / cierres[i])) > 0) ganadoras++;
  }
  return { operaciones, ganadoras, acierto: operaciones ? ganadoras / operaciones : 0, diasHabiles: h };
};
