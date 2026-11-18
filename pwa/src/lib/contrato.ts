// FIC: El contrato en palabras, para que se lea sin claves: "Compra call 87.5 (vence 17 dic 2027) · Vende call 105
// (vence 18 dic)". Las acciones de cobertura de Gamma se escriben como "Vende 13 acciones".
// FIC: Plain-words contract text (no +C / −C shorthand).
import type { Pierna, Plan } from '../types/screener';
import { fechaCorta } from './dates';

const strikeTxt = (k: number) => (k % 1 ? k.toFixed(2).replace(/0$/, '') : String(k));

/** Fecha de vencimiento: "18 dic" si es de este año; "17 dic 2027" si es de otro año. */
export const venceTxt = (vence: string, hoy: string) => (vence.slice(0, 4) === hoy.slice(0, 4) ? fechaCorta(vence) : `${fechaCorta(vence)} ${vence.slice(0, 4)}`);

/** Una pata en palabras: "Vende 2 calls 135 (vence 18 dic)". */
export const pataEnPalabras = (p: Pierna, hoy: string, contratos = 1): string => {
  const verbo = p.accion === 'COMPRA' ? 'Compra' : 'Vende';
  if (p.tipo === 'ACCION') return `${verbo} ${Math.round(p.cantidad * contratos)} acciones`;
  const n = p.cantidad * contratos;
  const tipo = p.tipo === 'CALL' ? 'call' : 'put';
  return `${verbo} ${n > 1 ? `${n} ${tipo}s` : tipo} ${strikeTxt(p.strike)} (vence ${venceTxt(p.vence, hoy)})`;
};

/** Las patas de opciones en palabras (sin las acciones de cobertura). */
export const patasEnPalabras = (plan: Plan): string[] =>
  plan.piernas.filter((p) => p.tipo !== 'ACCION').map((p) => pataEnPalabras(p, plan.hoy, plan.input.contratos));

/** Todo el contrato en una línea: "Compra call 87.5 (vence 17 dic 2027) · Vende call 105 (vence 18 dic)". */
export const contratoEnPalabras = (plan: Plan): string => patasEnPalabras(plan).join(' · ');

/** Explicación del ⓘ. */
export const AYUDA_CONTRATO = 'Compra o Vende = si la operación compra o vende esa opción. Call = opción de compra; put = opción de venta. El número es el strike (precio de ejercicio) y "vence" es la fecha en que se acaba la opción.';
