// FIC: "Mejor entrada en los próximos N días" (puntos extra; N lo elige la persona, 15 por defecto, de 1 a 90 días de
// calendario). Para la empresa y la estrategia elegidas evalúa entrar HOY o en cada día hábil de los próximos N días con
// el contrato del plan (strikes y vencimiento sacados de la cadena REAL de Alpaca):
//   · Hoy: primas reales de la cadena (las del plan).
//   · Días siguientes: PROYECCIÓN. Mismo precio de la acción que hoy y misma IV real de cada pata; la prima cambia solo
//     por el paso del tiempo (Black-Scholes con los días que le quedarían). No se adivina hacia dónde va el precio.
//   · Probabilidad de ganar: Monte Carlo (mismo método y semilla que el core Monte Carlo) desde la entrada hasta el
//     vencimiento más cercano; valor esperado = P/L promedio de esas trayectorias, en USD por estructura.
//   · Si al entrar ese día al contrato le quedarían menos de DTE_MINIMO días, la fila se ROLA al siguiente vencimiento
//     que SÍ existe en las cadenas reales ya cargadas (planPara arma el plan con esa cadena). Si no hay un vencimiento
//     cargado lo bastante lejos, ese día se reporta en sinVencimiento (la pantalla lo dice; no se inventan fechas).
// No hace peticiones: usa el plan y las cadenas que la pantalla ya tiene (no hay tormenta de llamadas).
// FIC: Next-15-days entry evaluator (today = real chain premiums; later days = Black-Scholes projection).
import type { EventoCalendario, Pierna, Plan } from '../types/screener';
import { blackScholes, TASA } from './quant';
import { deIso, diasEntre, iso, sumarDias, esHabil } from './dates';
import { generador, normal, semillaDe } from './random';

/** Días de calendario hacia adelante que se revisan por defecto (pedido del profesor). */
export const DIAS_VENTANA = 15;
/** Horizonte máximo que se puede pedir: 90 días de calendario (≈ 3 meses, lo que cubren las cadenas mensuales cargadas). */
export const DIAS_MAX_VENTANA = 90;

/** Valida el horizonte que escribe la persona: entero de 1 a DIAS_MAX_VENTANA; cualquier otra cosa → null. */
export const normalizarDias = (x: unknown): number | null => {
  const n = typeof x === 'string' ? (x.trim() === '' ? NaN : Number(x)) : typeof x === 'number' ? x : NaN;
  return Number.isInteger(n) && n >= 1 && n <= DIAS_MAX_VENTANA ? n : null;
};
/** Trayectorias de Monte Carlo por fila: 2,000 (la mitad del core) porque son ~11 filas y debe sentirse instantáneo. */
export const TRAYECTORIAS_15 = 2000;
/** Si al entrar quedan menos de 7 días al vencimiento la fila no se evalúa: con tan poco tiempo la opción es casi una apuesta binaria. */
export const DTE_MINIMO = 7;
/** Feriados de la bolsa de Nueva York (NYSE) 2026-2027: esos días no hay mercado y no se proponen como entrada. */
export const FERIADOS_NYSE = new Set([
  '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

export interface FilaEntrada {
  fecha: string;
  /** Días de calendario desde hoy */
  desplazamiento: number;
  /** true = primas reales de la cadena (hoy); false = proyección con Black-Scholes */
  real: boolean;
  dte: number;
  strike: number;
  strikeSecundario: number | null;
  /** Prima de la pata principal por acción */
  prima: number;
  /** Crédito (+) o débito (−) neto por estructura en USD */
  neto: number;
  probabilidad: number;
  valorEsperado: number;
  /** Eventos del calendario real entre la entrada y el vencimiento (resultados, ex-dividendo, FOMC) */
  eventos: string[];
  /** Vencimiento de la pata principal en esta fila */
  vence: string;
  /** true = el contrato original vencía muy pronto y se roló al siguiente vencimiento real cargado */
  rolado: boolean;
  mejor: boolean;
}

export interface OpcionesEntrada {
  /** Horizonte en días de calendario (1 a DIAS_MAX_VENTANA). Por defecto DIAS_VENTANA. */
  dias?: number;
  trayectorias?: number;
  /** Vencimientos con cadena REAL ya cargada (claves de Analisis.cadenas) */
  vencimientos?: string[];
  /** Arma el plan de la misma estrategia con otro vencimiento (con la cadena real de esa fecha); null si no se puede */
  planPara?: (vence: string) => Plan | null;
}

export interface ResultadoEntradas {
  dias: number;
  filas: FilaEntrada[];
  /** Días de entrada sin vencimiento cargado lo bastante lejos (no se evalúan) */
  sinVencimiento: string[];
}

const signo = (p: Pierna) => (p.accion === 'COMPRA' ? 1 : -1);

/** Días hábiles de bolsa (lunes a viernes sin feriados NYSE) desde hoy (incluido) hasta hoy + `dias`. */
export const diasDeEntrada = (hoy: string, dias = DIAS_VENTANA): string[] => {
  const out: string[] = [];
  for (let k = 0; k <= dias; k++) {
    const d = sumarDias(deIso(hoy), k);
    if (esHabil(d) && !FERIADOS_NYSE.has(iso(d))) out.push(iso(d));
  }
  return out;
};

/** Piernas del plan como quedarían entrando `k` días después: mismo strike y vencimiento, prima por Black-Scholes. */
export const piernasProyectadas = (plan: Plan, k: number): Pierna[] =>
  plan.piernas.map((p) => {
    if (p.tipo === 'ACCION' || k === 0) return p;
    const dte = p.dte - k;
    const r = blackScholes(p.tipo, plan.spot, p.strike, Math.max(dte, 0) / 365, p.iv);
    return { ...p, dte, prima: r.precio, delta: r.delta, gamma: r.gamma, theta: r.theta, vega: r.vega, cotizada: false };
  });

/** P/L (USD) al vencimiento más cercano de unas piernas: la que vence a su intrínseco, las demás con Black-Scholes. */
export const plAlVencer = (piernas: Pierna[], contratos: number, precio: number): number => {
  const dteFin = Math.min(...piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.dte));
  return piernas.reduce((s, p) => {
    if (p.tipo === 'ACCION') return s + signo(p) * p.cantidad * contratos * (precio - p.strike);
    const valor = blackScholes(p.tipo, precio, p.strike, (p.dte - dteFin) / 365, p.iv).precio;
    return s + signo(p) * p.cantidad * contratos * 100 * (valor - p.prima);
  }, 0);
};

/** Monte Carlo (movimiento browniano geométrico con σ = IV del plan) desde la entrada hasta el vencimiento más cercano. */
export const probabilidadEntrada = (plan: Plan, piernas: Pierna[], trayectorias = TRAYECTORIAS_15): { probabilidad: number; valorEsperado: number } => {
  const dteFin = Math.min(...piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.dte));
  const T = Math.max(dteFin, 0) / 365;
  const rand = generador(semillaDe(plan.ticker + plan.estrategia, 99));
  const drift = (TASA - 0.5 * plan.iv * plan.iv) * T;
  const vol = plan.iv * Math.sqrt(T);
  let ganadoras = 0;
  let suma = 0;
  for (let k = 0; k < trayectorias; k++) {
    const pl = plAlVencer(piernas, plan.input.contratos, plan.spot * Math.exp(drift + vol * normal(rand)));
    if (pl > 0) ganadoras++;
    suma += pl;
  }
  return { probabilidad: ganadoras / trayectorias, valorEsperado: suma / trayectorias };
};

const TXT_EVENTO: Record<EventoCalendario['tipo'], string> = { RESULTADOS: 'resultados', EX_DIVIDENDO: 'ex-dividendo', FOMC: 'junta FOMC', OPEX: 'vencimiento mensual' };

/**
 * Tabla de los próximos N días. La MEJOR fila es la de mayor valor esperado entre las que tienen probabilidad ≥ 50%;
 * si ninguna llega a 50%, la de mayor valor esperado (empate: mayor probabilidad).
 * Si N no es válido (fuera de 1…90 o no entero) lanza RangeError.
 */
export const evaluarEntradas = (plan: Plan, calendario: EventoCalendario[] = [], opciones: OpcionesEntrada = {}): ResultadoEntradas => {
  const dias = opciones.dias ?? DIAS_VENTANA;
  if (normalizarDias(dias) == null) throw new RangeError(`El horizonte debe ser un entero de 1 a ${DIAS_MAX_VENTANA} días (llegó ${dias}).`);
  const trayectorias = opciones.trayectorias ?? TRAYECTORIAS_15;
  // Vencimientos reales cargados, posteriores al del plan, en orden
  const posteriores = [...new Set(opciones.vencimientos ?? [])].filter((v) => v > plan.fechaFin).sort();
  const rolados = new Map<string, Plan | null>();
  const planDe = (v: string) => {
    if (!rolados.has(v)) {
      const p = opciones.planPara?.(v) ?? null;
      // Solo sirve si de verdad quedó en ese vencimiento y con todas sus cadenas cargadas
      rolados.set(v, p && p.fechaFin === v && p.faltanCadenas.length === 0 ? p : null);
    }
    return rolados.get(v)!;
  };
  const filas: FilaEntrada[] = [];
  const sinVencimiento: string[] = [];
  for (const fecha of diasDeEntrada(plan.hoy, dias)) {
    const k = diasEntre(plan.hoy, fecha);
    let base: Plan | null = plan;
    if (plan.dteFin - k < DTE_MINIMO) {
      // Rolar: el vencimiento real cargado cuyos días al vencer (desde esa entrada) queden más cerca de los del plan
      // original, con al menos DTE_MINIMO y como máximo el doble (o +30 días): así una operación de ~1 mes no se
      // convierte en una de 2 años (por ejemplo, no se rola a la fecha de la LEAPS).
      const tope = Math.max(2 * plan.dteFin, plan.dteFin + 30);
      const utiles = posteriores.filter((x) => diasEntre(fecha, x) >= DTE_MINIMO && diasEntre(fecha, x) <= tope);
      const v = utiles.reduce<string | null>((m, x) => (m == null || Math.abs(diasEntre(fecha, x) - plan.dteFin) < Math.abs(diasEntre(fecha, m) - plan.dteFin) ? x : m), null);
      base = v ? planDe(v) : null;
    }
    if (!base) { sinVencimiento.push(fecha); continue; }
    const principal = base.piernas.find((p) => p.tipo !== 'ACCION' && p.strike === base!.strikePrincipal) ?? base.piernas.find((p) => p.tipo !== 'ACCION')!;
    const piernas = piernasProyectadas(base, k);
    const pr = piernas.find((p) => p.tipo === principal.tipo && p.strike === principal.strike && p.vence === principal.vence)!;
    const { probabilidad, valorEsperado } = probabilidadEntrada(base, piernas, trayectorias);
    const neto = piernas.filter((p) => p.tipo !== 'ACCION').reduce((suma, p) => suma - signo(p) * p.cantidad * p.prima * 100, 0) * base.input.contratos;
    const eventos = calendario
      .filter((e) => e.tipo !== 'OPEX' && e.fecha >= fecha && e.fecha <= base!.fechaFin)
      .map((e) => `${TXT_EVENTO[e.tipo]} ${e.fecha.slice(8, 10)}/${e.fecha.slice(5, 7)}`);
    filas.push({
      fecha, desplazamiento: k, real: k === 0, dte: base.dteFin - k, strike: base.strikePrincipal, strikeSecundario: base.strikeSecundario,
      prima: pr.prima, neto, probabilidad, valorEsperado, eventos, vence: base.fechaFin, rolado: base !== plan, mejor: false,
    });
  }
  if (filas.length) {
    const candidatas = filas.some((f) => f.probabilidad >= 0.5) ? filas.filter((f) => f.probabilidad >= 0.5) : filas;
    const mejor = candidatas.reduce((m, f) => (f.valorEsperado > m.valorEsperado + 1e-9 || (Math.abs(f.valorEsperado - m.valorEsperado) <= 1e-9 && f.probabilidad > m.probabilidad) ? f : m));
    mejor.mejor = true;
  }
  return { dias, filas, sinVencimiento };
};

/** Igual que evaluarEntradas pero solo las filas (atajo para los 15 días por defecto). */
export const evaluarProximosDias = (plan: Plan, calendario: EventoCalendario[] = [], opciones: OpcionesEntrada = {}): FilaEntrada[] =>
  evaluarEntradas(plan, calendario, opciones).filas;
