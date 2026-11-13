// FIC: Construcción de cada estrategia (piernas, strikes por delta, vencimientos), P/L al vencimiento más cercano,
// Monte Carlo sembrado y backtest histórico. Reglas idénticas a CLAUDE.md del backend (sección F5).
// FIC: Strategy builders, P/L at nearest expiry, seeded Monte Carlo and historical backtest (backend F5 rules).
import type { Analisis, Griegas, Pierna, Plan, PlanInput, ResultadoBacktest, ResultadoMC, StrategyId } from '../types/screener';
import { diasEntre, vencimientos } from './dates';
import { blackScholes, strikePorDelta, TASA } from './quant';
import { generador, normal, semillaDe } from './random';

export const ESTRATEGIAS: { id: StrategyId; nombre: string; corto: string; color: string; descripcion: string; endpoint: string }[] = [
  { id: 'pmcc', nombre: 'PMCC / LEAPS', corto: 'PMCC', color: '#4c9be8', descripcion: 'Compra call LEAPS Δ≈0.80 + vende call corta Δ≈0.30', endpoint: '/estrategias/pmcc' },
  { id: 'wheel', nombre: 'The Wheel', corto: 'Wheel', color: '#2fb380', descripcion: 'Vende put en efectivo Δ≈0.30; si asignan, calls cubiertas', endpoint: '/estrategias/wheel' },
  { id: 'ratio_backspread', nombre: 'Ratio / Backspread', corto: 'Ratio', color: '#e3a03b', descripcion: 'Calls 1×2: ratio con IV alta, backspread con IV baja', endpoint: '/estrategias/ratio-spread' },
  { id: 'gamma_scalping', nombre: 'Gamma Scalping', corto: 'Gamma', color: '#c678dd', descripcion: 'Straddle ATM comprado + acciones delta-neutral', endpoint: '/estrategias/gamma-scalping' },
];

export const nombreEstrategia = (id: StrategyId) => ESTRATEGIAS.find((e) => e.id === id)!.nombre;
export const colorEstrategia = (id: StrategyId) => ESTRATEGIAS.find((e) => e.id === id)!.color;

export const varianteRatio = (a: Analisis) => (a.ivRank >= 50 ? 'RATIO' : 'BACKSPREAD');

/** Valores sugeridos para el panel operativo (se precargan al elegir una recomendación). */
export const inputSugerido = (a: Analisis, id: StrategyId): PlanInput => {
  const hoy = a.velas[a.velas.length - 1].fecha;
  const { mensuales } = vencimientos(hoy);
  const conDte = (min: number) => mensuales.find((v) => diasEntre(hoy, v) >= min) ?? mensuales[mensuales.length - 1];
  const largo = id === 'gamma_scalping' || (id === 'ratio_backspread' && varianteRatio(a) === 'BACKSPREAD');
  const deltaObjetivo = id === 'gamma_scalping' ? 0.5 : id === 'ratio_backspread' ? (varianteRatio(a) === 'RATIO' ? 0.25 : 0.3) : 0.3;
  return { deltaObjetivo, vence: conDte(largo ? 45 : 25), fechaInicio: hoy, contratos: 1 };
};

const pierna = (accion: Pierna['accion'], tipo: 'CALL' | 'PUT', S: number, K: number, vence: string, hoy: string, iv: number, cantidad = 1): Pierna => {
  const dte = diasEntre(hoy, vence);
  const r = blackScholes(tipo, S, K, dte / 365, iv);
  return { accion, tipo, strike: K, cantidad, prima: r.precio, vence, dte, delta: r.delta, gamma: r.gamma, theta: r.theta, vega: r.vega };
};

const signo = (p: Pierna) => (p.accion === 'COMPRA' ? 1 : -1);

export const construirPlan = (a: Analisis, id: StrategyId, override: Partial<PlanInput> = {}): Plan => {
  const input: PlanInput = { ...inputSugerido(a, id), ...override };
  const S = a.spot;
  const iv = a.iv;
  const hoy = a.velas[a.velas.length - 1].fecha;
  const { leaps } = vencimientos(hoy);
  const T = diasEntre(hoy, input.vence) / 365;
  const piernas: Pierna[] = [];
  let variante = '';
  let kPrincipal = 0;
  let kSecundario: number | null = null;

  if (id === 'pmcc') {
    variante = 'LEAPS + call corta';
    kPrincipal = input.strikePrincipal ?? strikePorDelta('CALL', S, T, iv, input.deltaObjetivo);
    kSecundario = input.strikeSecundario ?? strikePorDelta('CALL', S, diasEntre(hoy, leaps) / 365, iv * 0.95, 0.8);
    if (kPrincipal <= kSecundario) kPrincipal = kSecundario + Math.max(1, S * 0.02);
    piernas.push(pierna('COMPRA', 'CALL', S, kSecundario, leaps, hoy, iv * 0.95));
    piernas.push(pierna('VENTA', 'CALL', S, kPrincipal, input.vence, hoy, iv));
  } else if (id === 'wheel') {
    variante = 'Fase 1 · put en efectivo';
    kPrincipal = input.strikePrincipal ?? strikePorDelta('PUT', S, T, iv, input.deltaObjetivo);
    piernas.push(pierna('VENTA', 'PUT', S, kPrincipal, input.vence, hoy, iv));
  } else if (id === 'ratio_backspread') {
    variante = varianteRatio(a);
    kPrincipal = input.strikePrincipal ?? strikePorDelta('CALL', S, T, iv, input.deltaObjetivo);
    kSecundario = input.strikeSecundario ?? strikePorDelta('CALL', S, T, iv, 0.5);
    if (kSecundario >= kPrincipal) kSecundario = kPrincipal - Math.max(1, S * 0.03);
    if (variante === 'RATIO') {
      piernas.push(pierna('COMPRA', 'CALL', S, kSecundario, input.vence, hoy, iv, 1));
      piernas.push(pierna('VENTA', 'CALL', S, kPrincipal, input.vence, hoy, iv, 2));
    } else {
      piernas.push(pierna('VENTA', 'CALL', S, kSecundario, input.vence, hoy, iv, 1));
      piernas.push(pierna('COMPRA', 'CALL', S, kPrincipal, input.vence, hoy, iv, 2));
    }
  } else {
    variante = 'Straddle ATM + cobertura';
    kPrincipal = input.strikePrincipal ?? strikePorDelta('CALL', S, T, iv, input.deltaObjetivo);
    piernas.push(pierna('COMPRA', 'CALL', S, kPrincipal, input.vence, hoy, iv));
    piernas.push(pierna('COMPRA', 'PUT', S, kPrincipal, input.vence, hoy, iv));
  }

  // FIC: Gamma scalping: acciones = −(Δ neta por acción × 100 × contratos), en enteros.
  // FIC: Gamma scalping hedge: shares = −(net delta × 100 × contracts), rounded.
  let accionesCobertura = 0;
  if (id === 'gamma_scalping') {
    const deltaNeta = piernas.reduce((s, p) => s + signo(p) * p.cantidad * p.delta, 0);
    accionesCobertura = -Math.round(deltaNeta * 100 * input.contratos);
    if (accionesCobertura !== 0) {
      piernas.push({ accion: accionesCobertura > 0 ? 'COMPRA' : 'VENTA', tipo: 'ACCION', strike: S, cantidad: Math.abs(accionesCobertura) / input.contratos, prima: 0, vence: input.vence, dte: 0, delta: 1, gamma: 0, theta: 0, vega: 0 });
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
      const valor = blackScholes(p.tipo, precio, p.strike, resto, p.tipo === 'CALL' && p.vence === leaps ? iv * 0.95 : iv).precio;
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
