// FIC: PRNG determinístico (LCG) sembrado con el ticker: el mismo ticker produce siempre las mismas
// velas, eventos y trayectorias de Monte Carlo. Nunca Math.random() (reproducibilidad, Principio de Confluencia).
// FIC: Deterministic LCG seeded by ticker so the same input always yields the same signal.

export const semillaDe = (texto: string, sal = 0): number => {
  let s = sal * 7919;
  for (const ch of texto) s = (s + ch.charCodeAt(0) * 31) | 0;
  return s || 1;
};

export const generador = (semilla: number): (() => number) => {
  let s = semilla | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
};

/** Normal estándar con Box-Muller a partir de un generador uniforme. */
export const normal = (rand: () => number): number => {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export const entre = (rand: () => number, a: number, b: number): number => a + (b - a) * rand();
export const elegir = <T,>(rand: () => number, lista: readonly T[]): T => lista[Math.floor(rand() * lista.length)];
