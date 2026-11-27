// FIC: "Mejor entrada en los próximos 15 días" (puntos extra). Lo que pidió el profesor: "QUÉ DÍA de los próximos 15 y
// CON QUÉ STRIKE es el más indicado operar". Para la empresa y la estrategia elegidas evalúa entrar HOY o en cada día
// hábil de los próximos 15 días de calendario, con el vencimiento del contrato y con varios STRIKES REALES de su cadena
// (STRIKES_POR_DIA alrededor del strike del contrato, ver strikesCandidatos):
//   · Hoy: primas reales de la cadena.
//   · Días siguientes: PROYECCIÓN. Precio de la acción = camino central de la proyección de velas (lib/proyeccionVelas.ts,
//     el modelo que menos se equivocó en esta empresa); sin proyección, el precio de hoy. Misma IV real de cada pata; la
//     prima se recalcula con Black-Scholes con ese precio y los días que le quedarían. No es un pronóstico.
//   · Probabilidad de ganar: Monte Carlo (mismo método y semilla que el core Monte Carlo) desde la entrada hasta el
//     vencimiento más cercano; valor esperado = P/L promedio de esas trayectorias, en USD por estructura.
// No hace peticiones: usa el plan y las cadenas que la pantalla ya tiene (no hay tormenta de llamadas).
// FIC: Next-15-days entry evaluator (today = real chain premiums; later days = Black-Scholes projection).
import type { Contrato, EventoCalendario, Pierna, Plan } from '../types/screener';
import { blackScholes, TASA } from './quant';
import { deIso, diasEntre, iso, sumarDias, esHabil } from './dates';
import { generador, normal, semillaDe } from './random';

/** Días de calendario hacia adelante que se revisan (pedido del profesor). */
export const DIAS_VENTANA = 15;
/** Trayectorias de Monte Carlo por fila: 2,000 (la mitad del core) porque son ~11 filas y debe sentirse instantáneo. */
export const TRAYECTORIAS_15 = 2000;
/** Strikes reales que se comparan cada día (pedido del profesor: "con qué strike") [Equipo]: 5 alrededor del del contrato. */
export const STRIKES_POR_DIA = 5;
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
  /** Precio de la acción con el que se evaluó (hoy: el real; después: el de la proyección o el de hoy) */
  spot: number;
  /** true = el precio de ese día salió de la proyección de velas */
  spotProyectado: boolean;
  /** Reglas de seguridad (vetos de los cores) que rompe este strike; una fila con vetos nunca es la mejor */
  vetos: string[];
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

/**
 * Piernas del plan como quedarían entrando `k` días después con la acción en `spot` (por defecto, el precio de hoy):
 * mismo strike y vencimiento, prima por Black-Scholes. Las acciones de cobertura (Gamma) se compran a ese precio y su
 * cantidad se recalcula con la delta de ese día (misma regla que construirPlan: −Δ neta × 100 × contratos).
 */
export const piernasProyectadas = (plan: Plan, k: number, spot = plan.spot): Pierna[] => {
  if (k === 0) return plan.piernas;
  const opciones = plan.piernas.filter((p) => p.tipo !== 'ACCION').map((p) => {
    const dte = p.dte - k;
    const r = blackScholes(p.tipo as 'CALL' | 'PUT', spot, p.strike, Math.max(dte, 0) / 365, p.iv);
    return { ...p, dte, prima: r.precio, delta: r.delta, gamma: r.gamma, theta: r.theta, vega: r.vega, cotizada: false };
  });
  const accion = plan.piernas.find((p) => p.tipo === 'ACCION');
  if (!accion) return opciones;
  const c = plan.input.contratos;
  const acciones = -Math.round(opciones.reduce((s, p) => s + signo(p) * p.cantidad * p.delta, 0) * 100 * c);
  return acciones === 0 ? opciones : [...opciones, { ...accion, accion: acciones > 0 ? 'COMPRA' : 'VENTA', strike: spot, cantidad: Math.abs(acciones) / c }];
};

/** P/L (USD) al vencimiento más cercano de unas piernas: la que vence a su intrínseco, las demás con Black-Scholes. */
export const plAlVencer = (piernas: Pierna[], contratos: number, precio: number): number => {
  const dteFin = Math.min(...piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.dte));
  return piernas.reduce((s, p) => {
    if (p.tipo === 'ACCION') return s + signo(p) * p.cantidad * contratos * (precio - p.strike);
    const valor = blackScholes(p.tipo, precio, p.strike, (p.dte - dteFin) / 365, p.iv).precio;
    return s + signo(p) * p.cantidad * contratos * 100 * (valor - p.prima);
  }, 0);
};

/** Monte Carlo (movimiento browniano geométrico con σ = IV del plan) desde la entrada (precio `spot`) hasta el vencimiento más cercano. */
export const probabilidadEntrada = (plan: Plan, piernas: Pierna[], trayectorias = TRAYECTORIAS_15, spot = plan.spot): { probabilidad: number; valorEsperado: number } => {
  const dteFin = Math.min(...piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.dte));
  const T = Math.max(dteFin, 0) / 365;
  const rand = generador(semillaDe(plan.ticker + plan.estrategia, 99));
  const drift = (TASA - 0.5 * plan.iv * plan.iv) * T;
  const vol = plan.iv * Math.sqrt(T);
  let ganadoras = 0;
  let suma = 0;
  for (let k = 0; k < trayectorias; k++) {
    const pl = plAlVencer(piernas, plan.input.contratos, spot * Math.exp(drift + vol * normal(rand)));
    if (pl > 0) ganadoras++;
    suma += pl;
  }
  return { probabilidad: ganadoras / trayectorias, valorEsperado: suma / trayectorias };
};

const TXT_EVENTO: Record<EventoCalendario['tipo'], string> = { RESULTADOS: 'resultados', EX_DIVIDENDO: 'ex-dividendo', FOMC: 'junta FOMC', OPEX: 'vencimiento mensual' };

/** Regla de "la mejor": mayor valor esperado entre las que tienen probabilidad ≥ 50% (si ninguna llega, entre todas);
 * empate: mayor probabilidad. Las filas con vetos no compiten. null si no queda ninguna. */
export const elegirMejor = (filas: FilaEntrada[]): FilaEntrada | null => {
  const sinVeto = filas.filter((f) => !f.vetos.length);
  if (!sinVeto.length) return null;
  const candidatas = sinVeto.some((f) => f.probabilidad >= 0.5) ? sinVeto.filter((f) => f.probabilidad >= 0.5) : sinVeto;
  return candidatas.reduce((m, f) => (f.valorEsperado > m.valorEsperado + 1e-9 || (Math.abs(f.valorEsperado - m.valorEsperado) <= 1e-9 && f.probabilidad > m.probabilidad) ? f : m));
};

/**
 * Tabla de los próximos 15 días de UN contrato (un strike). La MEJOR fila es la de mayor valor esperado entre las que
 * tienen probabilidad ≥ 50%; si ninguna llega a 50%, la de mayor valor esperado (empate: mayor probabilidad).
 * opciones.precios = precio esperado de la acción por fecha (proyección); sin él, el precio de hoy todos los días.
 */
export const evaluarProximosDias = (plan: Plan, calendario: EventoCalendario[] = [], trayectorias = TRAYECTORIAS_15,
  opciones: { precios?: Record<string, number> | null; vetos?: string[] } = {}): FilaEntrada[] => {
  const principal = plan.piernas.find((p) => p.tipo !== 'ACCION' && p.strike === plan.strikePrincipal) ?? plan.piernas.find((p) => p.tipo !== 'ACCION')!;
  const filas: FilaEntrada[] = [];
  for (const fecha of diasDeEntrada(plan.hoy)) {
    const k = diasEntre(plan.hoy, fecha);
    const dte = plan.dteFin - k;
    if (dte < DTE_MINIMO) continue;
    const proyectado = k > 0 && Number(opciones.precios?.[fecha]) > 0;
    const spot = proyectado ? Number(opciones.precios![fecha]) : plan.spot;
    const piernas = piernasProyectadas(plan, k, spot);
    const pr = piernas.find((p) => p.tipo === principal.tipo && p.strike === principal.strike && p.vence === principal.vence)!;
    const { probabilidad, valorEsperado } = probabilidadEntrada(plan, piernas, trayectorias, spot);
    const neto = piernas.filter((p) => p.tipo !== 'ACCION').reduce((s, p) => s - signo(p) * p.cantidad * p.prima * 100, 0) * plan.input.contratos;
    const eventos = calendario
      .filter((e) => e.tipo !== 'OPEX' && e.fecha >= fecha && e.fecha <= plan.fechaFin)
      .map((e) => `${TXT_EVENTO[e.tipo]} ${e.fecha.slice(8, 10)}/${e.fecha.slice(5, 7)}`);
    filas.push({ fecha, desplazamiento: k, real: k === 0, dte, strike: plan.strikePrincipal, strikeSecundario: plan.strikeSecundario, prima: pr.prima, neto, probabilidad, valorEsperado, eventos, mejor: false, spot, spotProyectado: proyectado, vetos: opciones.vetos ?? [] });
  }
  const mejor = elegirMejor(filas) ?? (filas.length && !(opciones.vetos ?? []).length ? filas[0] : null);
  if (mejor) mejor.mejor = true;
  return filas;
};

// ---------- QUÉ DÍA y CON QUÉ STRIKE ----------

/** La pata que cambia de strike en cada estrategia: la del strike principal (Wheel: el put; PMCC: la call corta;
 * Ratio/Backspread: la pata ×2; Gamma: call y put del straddle, que comparten strike). */
const patasPrincipales = (plan: Plan) => plan.piernas.filter((p) => p.tipo !== 'ACCION' && p.strike === plan.strikePrincipal);

/**
 * Strikes REALES de la cadena (vencimiento del contrato) que se comparan: los STRIKES_POR_DIA más cercanos a `centro`
 * (el strike que eligió el recomendador; por defecto el del contrato) que tengan precio y respeten la regla de cada
 * estrategia [Estándar de cada estrategia]. Con un centro FIJO, al usar el strike ganador la lista no se recorre y la
 * tabla no "persigue" otro strike cada vez:
 *   Wheel → put fuera del dinero (strike < precio) · PMCC → call corta arriba del precio y de la LEAPS ·
 *   Ratio/Backspread → la pata ×2 arriba de K1 · Gamma → que exista call Y put en ese strike (straddle).
 * Siempre incluye el strike del contrato (aunque quede fuera de los n). De menor a mayor.
 */
export const strikesCandidatos = (plan: Plan, cadena: Contrato[] | null | undefined, n = STRIKES_POR_DIA, centro = plan.strikePrincipal): number[] => {
  const principal = patasPrincipales(plan)[0];
  if (!principal || !cadena?.length) return [plan.strikePrincipal];
  const conPrecio = (c: Contrato) => c.vence === principal.vence && (c.prima ?? 0) > 0;
  const tipo = principal.tipo as 'CALL' | 'PUT';
  const puts = new Set(cadena.filter((c) => c.tipo === 'PUT' && conPrecio(c)).map((c) => c.strike));
  const valido = (k: number) => {
    switch (plan.estrategia) {
      case 'wheel': return k < plan.spot;
      case 'pmcc': return k > Math.max(plan.spot, plan.strikeSecundario ?? 0);
      case 'ratio_backspread': return k > (plan.strikeSecundario ?? 0);
      case 'gamma_scalping': return puts.has(k);
      default: return true;
    }
  };
  const lista = [...new Set(cadena.filter((c) => c.tipo === tipo && conPrecio(c) && valido(c.strike)).map((c) => c.strike))]
    .sort((x, y) => Math.abs(x - centro) - Math.abs(y - centro) || x - y)
    .slice(0, n);
  if (!lista.includes(plan.strikePrincipal)) lista.push(plan.strikePrincipal);
  return [...new Set(lista)].sort((x, y) => x - y);
};

/** Un strike a comparar: su plan (armado con la cadena real, como construirPlan) y sus vetos de los cores. */
export interface CandidatoStrike { strike: number; plan: Plan; vetos: string[] }

export interface DiaEvaluado {
  fecha: string;
  real: boolean;
  dte: number;
  spot: number;
  spotProyectado: boolean;
  /** Todas las combinaciones de ese día (un strike cada una), de menor a mayor strike */
  filas: FilaEntrada[];
  /** El mejor strike de ese día (null si todos tienen veto) */
  mejor: FilaEntrada | null;
}

export interface ResultadoDiaStrike {
  dias: DiaEvaluado[];
  /** La mejor combinación de día y strike de toda la tabla (null si ninguna se puede) */
  mejor: FilaEntrada | null;
  strikes: number[];
}

/**
 * Compara cada día de entrada × cada strike candidato y marca el mejor strike de cada día y la mejor combinación de
 * todas, con la misma regla de siempre (elegirMejor). Las combinaciones con vetos se muestran pero nunca ganan.
 */
export const evaluarDiaYStrike = (candidatos: CandidatoStrike[], calendario: EventoCalendario[] = [],
  opciones: { precios?: Record<string, number> | null; trayectorias?: number } = {}): ResultadoDiaStrike => {
  const porCandidato = candidatos.map((c) =>
    evaluarProximosDias(c.plan, calendario, opciones.trayectorias ?? TRAYECTORIAS_15, { precios: opciones.precios, vetos: c.vetos })
      .map((f) => ({ ...f, mejor: false })));
  const fechas = [...new Set(porCandidato.flat().map((f) => f.fecha))].sort();
  const dias: DiaEvaluado[] = fechas.map((fecha) => {
    const filas = porCandidato.flatMap((fs) => fs.filter((f) => f.fecha === fecha)).sort((x, y) => x.strike - y.strike);
    const base = filas[0];
    return { fecha, real: base.real, dte: base.dte, spot: base.spot, spotProyectado: base.spotProyectado, filas, mejor: elegirMejor(filas) };
  });
  const mejor = elegirMejor(dias.flatMap((d) => (d.mejor ? [d.mejor] : [])));
  if (mejor) mejor.mejor = true;
  return { dias, mejor, strikes: candidatos.map((c) => c.strike) };
};
