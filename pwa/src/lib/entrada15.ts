// FIC: "Mejor entrada en los próximos 15 días" (puntos extra). Para la empresa y la estrategia elegidas evalúa entrar
// HOY o en cada día hábil de los próximos 15 días de calendario con el MISMO contrato del plan (strikes y vencimiento
// sacados de la cadena REAL de Alpaca):
//   · Hoy: primas reales de la cadena (las del plan).
//   · Días siguientes: PROYECCIÓN. Mismo precio de la acción que hoy y misma IV real de cada pata; la prima cambia solo
//     por el paso del tiempo (Black-Scholes con los días que le quedarían). No se adivina hacia dónde va el precio.
//   · Probabilidad de ganar: Monte Carlo (mismo método y semilla que el core Monte Carlo) desde la entrada hasta el
//     vencimiento más cercano; valor esperado = P/L promedio de esas trayectorias, en USD por estructura.
// No hace peticiones: usa el plan y las cadenas que la pantalla ya tiene (no hay tormenta de llamadas).
// FIC: Next-15-days entry evaluator (today = real chain premiums; later days = Black-Scholes projection).
import type { EventoCalendario, Pierna, Plan } from '../types/screener';
import { blackScholes, TASA } from './quant';
import { deIso, diasEntre, iso, sumarDias, esHabil } from './dates';
import { generador, normal, semillaDe } from './random';

/** Días de calendario hacia adelante que se revisan (pedido del profesor). */
export const DIAS_VENTANA = 15;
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
  mejor: boolean;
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
 * Tabla de los próximos 15 días. La MEJOR fila es la de mayor valor esperado entre las que tienen probabilidad ≥ 50%;
 * si ninguna llega a 50%, la de mayor valor esperado (empate: mayor probabilidad).
 */
export const evaluarProximosDias = (plan: Plan, calendario: EventoCalendario[] = [], trayectorias = TRAYECTORIAS_15): FilaEntrada[] => {
  const principal = plan.piernas.find((p) => p.tipo !== 'ACCION' && p.strike === plan.strikePrincipal) ?? plan.piernas.find((p) => p.tipo !== 'ACCION')!;
  const filas: FilaEntrada[] = [];
  for (const fecha of diasDeEntrada(plan.hoy)) {
    const k = diasEntre(plan.hoy, fecha);
    const dte = plan.dteFin - k;
    if (dte < DTE_MINIMO) continue;
    const piernas = piernasProyectadas(plan, k);
    const pr = piernas.find((p) => p.tipo === principal.tipo && p.strike === principal.strike && p.vence === principal.vence)!;
    const { probabilidad, valorEsperado } = probabilidadEntrada(plan, piernas, trayectorias);
    const neto = piernas.filter((p) => p.tipo !== 'ACCION').reduce((s, p) => s - signo(p) * p.cantidad * p.prima * 100, 0) * plan.input.contratos;
    const eventos = calendario
      .filter((e) => e.tipo !== 'OPEX' && e.fecha >= fecha && e.fecha <= plan.fechaFin)
      .map((e) => `${TXT_EVENTO[e.tipo]} ${e.fecha.slice(8, 10)}/${e.fecha.slice(5, 7)}`);
    filas.push({ fecha, desplazamiento: k, real: k === 0, dte, strike: plan.strikePrincipal, strikeSecundario: plan.strikeSecundario, prima: pr.prima, neto, probabilidad, valorEsperado, eventos, mejor: false });
  }
  if (filas.length) {
    const candidatas = filas.some((f) => f.probabilidad >= 0.5) ? filas.filter((f) => f.probabilidad >= 0.5) : filas;
    const mejor = candidatas.reduce((m, f) => (f.valorEsperado > m.valorEsperado + 1e-9 || (Math.abs(f.valorEsperado - m.valorEsperado) <= 1e-9 && f.probabilidad > m.probabilidad) ? f : m));
    mejor.mejor = true;
  }
  return filas;
};
