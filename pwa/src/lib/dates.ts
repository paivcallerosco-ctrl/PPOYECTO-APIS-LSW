// FIC: Fechas en hábiles (lunes a viernes, sin festivos) y vencimientos mensuales (3er viernes).
// FIC: Business-day helpers and monthly expirations (third Friday).

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export const iso = (d: Date): string => d.toISOString().slice(0, 10);
export const deIso = (s: string): Date => new Date(`${s}T00:00:00Z`);

export const hoyUtc = (): Date => {
  const a = new Date();
  return new Date(Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()));
};

export const esHabil = (d: Date): boolean => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;

export const sumarDias = (d: Date, n: number): Date => new Date(d.getTime() + n * 86400000);

export const ultimoHabil = (d: Date): Date => {
  let x = d;
  while (!esHabil(x)) x = sumarDias(x, -1);
  return x;
};

/** n días hábiles que terminan en `fin` (incluido), en orden cronológico. */
export const habilesHasta = (fin: Date, n: number): string[] => {
  const out: string[] = [];
  let x = ultimoHabil(fin);
  while (out.length < n) {
    if (esHabil(x)) out.push(iso(x));
    x = sumarDias(x, -1);
  }
  return out.reverse();
};

/** Hábiles después de `desde` (excluido) hasta `hasta` (incluido). */
export const habilesEntre = (desde: string, hasta: string): string[] => {
  const out: string[] = [];
  let x = sumarDias(deIso(desde), 1);
  const fin = deIso(hasta);
  while (x <= fin) {
    if (esHabil(x)) out.push(iso(x));
    x = sumarDias(x, 1);
  }
  return out;
};

export const diasEntre = (a: string, b: string): number => Math.round((deIso(b).getTime() - deIso(a).getTime()) / 86400000);

export const tercerViernes = (anio: number, mes: number): string => {
  const d = new Date(Date.UTC(anio, mes, 1));
  const primerViernes = 1 + ((5 - d.getUTCDay() + 7) % 7);
  return iso(new Date(Date.UTC(anio, mes, primerViernes + 14)));
};

/** Vencimientos mensuales a partir de `desde` (con al menos 7 días) más una LEAPS de enero a > 1 año. */
export const vencimientos = (desde: string): { mensuales: string[]; leaps: string } => {
  const d = deIso(desde);
  const mensuales: string[] = [];
  for (let k = 0; mensuales.length < 5 && k < 10; k++) {
    const anio = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12);
    const mes = (d.getUTCMonth() + k) % 12;
    const v = tercerViernes(anio, mes);
    if (diasEntre(desde, v) >= 7) mensuales.push(v);
  }
  let anioLeaps = d.getUTCFullYear() + 1;
  let leaps = tercerViernes(anioLeaps, 0);
  while (diasEntre(desde, leaps) < 380) leaps = tercerViernes(++anioLeaps, 0);
  return { mensuales, leaps };
};

export const fechaCorta = (s: string): string => {
  const d = deIso(s);
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
};

export const fechaLarga = (s: string): string => {
  const d = deIso(s);
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export const nombreMes = (s: string): string => MESES[deIso(s).getUTCMonth()];
