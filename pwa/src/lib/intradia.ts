// FIC: Temporalidades cortas de la gráfica (5H, 1D, 1S) con velas intradía REALES de Alpaca (GET /mercado/barras?timeframe=).
// Solo cambian la VISTA de la gráfica: los cores, la calificación y el backtest siguen usando velas diarias.
// Las horas se muestran en hora de Nueva York (la del mercado: abre 9:30 y cierra 16:00 = 7:30 a 14:00 en Mazatlán).
// Fuera de horario la gráfica muestra la última sesión disponible y lo dice (no es un error ni se inventan velas).
// FIC: Short chart timeframes (5H/1D/1S) built from real intraday bars; pure helpers, no React.

export type TemporalidadCorta = '5H' | '1D' | '1S';

export interface VelaIntradia {
  /** Fecha y hora de inicio de la vela en UTC (ISO, como la manda Alpaca) */
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Qué velas se piden para cada botón:
 *  - 5H y 1D usan velas de 5 minutos (78 velas por sesión regular); comparten la misma petición.
 *  - 1S usa velas de 30 minutos (13 por sesión × 5 sesiones = 65 velas): legibles en el ancho de la gráfica.
 * `limite` cubre también el horario extendido que manda el feed IEX (se filtra después).
 */
export const CONFIG_CORTA: Record<TemporalidadCorta, { timeframe: '5Min' | '30Min'; limite: number; nombre: string }> = {
  '5H': { timeframe: '5Min', limite: 400, nombre: 'Últimas 5 horas de mercado · velas de 5 min' },
  '1D': { timeframe: '5Min', limite: 400, nombre: 'Última sesión · velas de 5 min' },
  '1S': { timeframe: '30Min', limite: 300, nombre: 'Últimas 5 sesiones · velas de 30 min' },
};

/** Velas de 5 min en 5 horas (5 × 60 / 5). */
export const VELAS_5H = 60;
/** Sesiones de una semana bursátil. */
export const SESIONES_SEMANA = 5;
// Horario regular de la bolsa en minutos desde medianoche (hora de Nueva York): 9:30 = 570, 16:00 = 960.
export const APERTURA_MIN = 570;
export const CIERRE_MIN = 960;

const FORMATO_NY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Fecha (yyyy-mm-dd) y minutos desde medianoche de un instante, en hora de Nueva York. */
export const partesNY = (t: string | Date): { fecha: string; minutos: number } => {
  const p = Object.fromEntries(FORMATO_NY.formatToParts(typeof t === 'string' ? new Date(t) : t).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, minutos: Number(p.hour) * 60 + Number(p.minute) };
};

/** "HH:MM" en hora de Nueva York (para el eje de la gráfica intradía). */
export const horaMinuto = (t: string): string => {
  const { minutos } = partesNY(t);
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
};

/** La vela empieza dentro del horario regular (9:30 ≤ inicio < 16:00, hora de Nueva York). */
export const enHorarioRegular = (t: string): boolean => {
  const { minutos } = partesNY(t);
  return minutos >= APERTURA_MIN && minutos < CIERRE_MIN;
};

export interface VistaIntradia {
  velas: VelaIntradia[];
  /** Sesiones (fechas de Nueva York) que aparecen, de la más vieja a la más nueva */
  sesiones: string[];
  /** Fecha de la última sesión que se muestra */
  ultimaSesion: string | null;
}

/**
 * Recorta las velas intradía a lo que pide el botón (solo horario regular):
 *  - 5H: las últimas 60 velas de 5 min (5 horas de mercado; temprano en el día pueden incluir el final de la sesión anterior).
 *  - 1D: todas las velas de la última sesión.
 *  - 1S: las velas de las últimas 5 sesiones.
 */
export const recortarIntradia = (barras: VelaIntradia[], temp: TemporalidadCorta): VistaIntradia => {
  const regulares = [...barras].filter((b) => enHorarioRegular(b.t)).sort((x, y) => x.t.localeCompare(y.t));
  const fechaDe = (b: VelaIntradia) => partesNY(b.t).fecha;
  const todas = [...new Set(regulares.map(fechaDe))];
  const ultimaSesion = todas.length ? todas[todas.length - 1] : null;
  let velas: VelaIntradia[];
  if (temp === '5H') velas = regulares.slice(-VELAS_5H);
  else if (temp === '1D') velas = regulares.filter((b) => fechaDe(b) === ultimaSesion);
  else {
    const ultimas = new Set(todas.slice(-SESIONES_SEMANA));
    velas = regulares.filter((b) => ultimas.has(fechaDe(b)));
  }
  return { velas, sesiones: [...new Set(velas.map(fechaDe))], ultimaSesion };
};

/**
 * Aviso para la gráfica cuando lo que se ve NO es la sesión en curso (mercado cerrado, fin de semana, antes de abrir).
 * null = se está viendo la sesión de hoy con el mercado abierto.
 */
export const avisoSesion = (ultimaSesion: string | null, ahora: Date = new Date()): string | null => {
  if (!ultimaSesion) return 'Alpaca no regresó velas intradía en horario regular para esta empresa.';
  const { fecha, minutos } = partesNY(ahora);
  const abierto = minutos >= APERTURA_MIN && minutos < CIERRE_MIN && ![0, 6].includes(new Date(`${fecha}T12:00:00Z`).getUTCDay());
  if (ultimaSesion === fecha && abierto) return null;
  if (ultimaSesion === fecha) return `Mercado cerrado: se muestra la sesión de hoy (${ultimaSesion}) completa.`;
  return `Mercado cerrado: se muestra la última sesión disponible (${ultimaSesion}).`;
};

/** Marcas del eje X: índice de la vela y su texto ("HH:MM", o la fecha corta al empezar cada sesión en 1S). */
export const marcasEje = (velas: VelaIntradia[], maxMarcas = 8): { i: number; texto: string; nuevaSesion: boolean }[] => {
  if (!velas.length) return [];
  const paso = Math.max(1, Math.ceil(velas.length / maxMarcas));
  const out: { i: number; texto: string; nuevaSesion: boolean }[] = [];
  // Con varias sesiones (1S, o 5H temprano en el día) cada sesión empieza con su fecha, también la primera
  const varias = partesNY(velas[0].t).fecha !== partesNY(velas[velas.length - 1].t).fecha;
  let anterior = '';
  velas.forEach((b, i) => {
    const { fecha } = partesNY(b.t);
    const nueva = fecha !== anterior;
    anterior = fecha;
    if (nueva && (i > 0 || varias)) {
      // La fecha de la sesión manda: se quita una hora que haya quedado pegada antes (se encimaban "15:00" y "20/11")
      for (let k = out.length - 1; k >= 0 && i - out[k].i < paso / 2; k -= 1) if (!out[k].nuevaSesion) out.splice(k, 1);
      out.push({ i, texto: `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`, nuevaSesion: true });
    }
    else if (i % paso === 0 && !out.some((m) => Math.abs(m.i - i) < paso / 2)) out.push({ i, texto: horaMinuto(b.t), nuevaSesion: false });
  });
  return out;
};
