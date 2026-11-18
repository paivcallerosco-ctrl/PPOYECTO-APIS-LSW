// FIC: Strike de referencia de una señal con fecha. Las señales del precio de la acción (cruces, RSI, MACD, noticias) no
// son de un contrato, así que el strike que se muestra es el strike LISTADO más cercano al precio de esa fecha.
// Es una referencia: el broker solo da la cadena de hoy, no la de aquel día.
// FIC: Reference strike for a dated stock-price signal: the nearest currently listed strike.
import type { Contrato } from '../types/screener';

/** Todos los strikes que hoy existen en la cadena (todos los vencimientos), ordenados y sin repetir. */
export const strikesListados = (cadenas: Record<string, Contrato[]>): number[] =>
  [...new Set(Object.values(cadenas).flat().map((c) => c.strike).filter(Number.isFinite))].sort((a, b) => a - b);

/** Saltos comunes de strike por precio, para cuando el precio de la señal cae fuera de los strikes listados. */
const salto = (p: number) => (p < 25 ? 1 : p < 100 ? 2.5 : p < 500 ? 5 : 10);

export const strikeReferencia = (precio: number, listados: number[]): number => {
  if (listados.length >= 2 && precio >= listados[0] && precio <= listados[listados.length - 1]) {
    return listados.reduce((mejor, k) => (Math.abs(k - precio) < Math.abs(mejor - precio) ? k : mejor), listados[0]);
  }
  const s = salto(precio);
  return Math.round(precio / s) * s;
};
