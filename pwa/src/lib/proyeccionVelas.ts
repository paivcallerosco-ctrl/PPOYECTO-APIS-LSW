// FIC: Velas de PROYECCIÓN de las próximas 2 semanas (10 días hábiles) con soportes y resistencias. Sin azar ni
// Monte Carlo: cada vela se calcula a partir de la anterior ("como van saliendo los cálculos"):
//   1. Dirección (drift): pendiente de la regresión lineal de los últimos 20 cierres reales, que se va apagando
//      un poco cada día (AMORTIGUAR) porque una tendencia no sigue igual para siempre.
//   2. Tamaño de la vela: ATR 14 (rango promedio real de un día). El cuerpo es el drift; las mechas completan el ATR.
//   3. Soportes y resistencias (los MISMOS de la gráfica, lib/soportes.ts) funcionan como barreras: si el máximo
//      llega a una resistencia (o el mínimo a un soporte) — se cuenta cuando el CIERRE proyectado queda a menos de
//      TOQUE_ATR del nivel, no solo la mecha —, la vela deja la mecha en el nivel, cierra del lado de
//      adentro y las siguientes velas se regresan (REBOTE). Si la tendencia es fuerte (ADX ≥ 25) en esa dirección y
//      el nivel tiene pocos toques (≤ 2), lo ROMPE: cierra del otro lado y el nivel cambia de papel
//      (resistencia rota → soporte; soporte roto → resistencia).
// Incluye un backtest: la misma proyección desde muchos puntos del pasado contra las 10 velas reales que siguieron.
// Es una proyección para ilustrar escenarios con S/R, NO un pronóstico. No cambia ningún core ni calificación.
// FIC: Deterministic 2-week projected candles driven by trend slope, ATR and support/resistance barriers.
import type { Nivel, Vela } from '../types/screener';
import { atr } from './matematica';
import { adx } from './tendencia';
import { nivelesSR } from './soportes';
import { FERIADOS_NYSE } from './entrada15';
import { deIso, esHabil, iso, sumarDias } from './dates';

/** 2 semanas bursátiles = 10 días hábiles (pedido del profesor). */
export const VELAS_PROYECCION = 10;
/** Cierres para la pendiente [Estándar: 20 días ≈ 1 mes bursátil, la misma ventana de la SMA20]. */
export const VENTANA_PENDIENTE = 20;
/** Cada día el drift conserva el 85% del anterior [Equipo]: a los 10 días queda ≈ 20% (la tendencia se agota). */
export const AMORTIGUAR = 0.85;
/** Distancia para "tocar" un nivel: 0.25 ATR [Equipo] (un cuarto del rango diario cuenta como llegar al nivel). */
export const TOQUE_ATR = 0.25;
/** Tras rebotar, el siguiente drift apunta al otro lado con 35% del ATR [Equipo]: un rebote suave, para que en canales
 * angostos (más chicos que el ATR) el precio no brinque de un nivel al otro todos los días. */
export const REBOTE_ATR = 0.35;
/** ADX ≥ 25 = tendencia con fuerza [Estándar, Wilder]; con eso un nivel débil se puede romper. */
export const ADX_RUPTURA = 25;
/** Nivel débil = 2 toques o menos [Equipo]: los niveles con más toques aguantan. */
export const TOQUES_DEBIL = 2;
/** Velas reales mínimas para proyectar: 130 (las mismas que usan los soportes/resistencias de la gráfica, ≈ 6 meses). */
export const MIN_VELAS = 130;

export type EventoProyeccion = 'REBOTE_R' | 'REBOTE_S' | 'RUPTURA_R' | 'RUPTURA_S' | 'SIN_NIVEL';

export interface VelaProyectada {
  fecha: string;
  o: number;
  h: number;
  l: number;
  c: number;
  evento: EventoProyeccion;
  /** Nivel que tocó (null si no hubo nivel cerca) */
  nivel: number | null;
  /** Texto para la tabla y el tooltip: "rebote en R 412.29", "ruptura de S 346.05", "sin nivel cerca" */
  texto: string;
}

/** Los próximos n días hábiles de bolsa después de `desde` (sin fines de semana ni feriados NYSE). */
export const diasHabilesSiguientes = (desde: string, n = VELAS_PROYECCION): string[] => {
  const out: string[] = [];
  let d = deIso(desde);
  while (out.length < n) {
    d = sumarDias(d, 1);
    if (esHabil(d) && !FERIADOS_NYSE.has(iso(d))) out.push(iso(d));
  }
  return out;
};

/** Pendiente por día de la regresión lineal (mínimos cuadrados) de unos cierres. */
export const pendiente = (cierres: number[]): number => {
  const n = cierres.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = cierres.reduce((s, c) => s + c, 0) / n;
  let num = 0;
  let den = 0;
  cierres.forEach((c, i) => { num += (i - mx) * (c - my); den += (i - mx) ** 2; });
  return num / den;
};

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Proyección pura. velas = velas diarias REALES (de la más vieja a la más nueva). niveles = soportes y resistencias
 * (si no se pasan, se calculan como en la gráfica con las últimas 130 velas). Menos de MIN_VELAS velas → [].
 */
export const proyectarVelas = (velas: Vela[], niveles?: { soportes: Nivel[]; resistencias: Nivel[] }, n = VELAS_PROYECCION): VelaProyectada[] => {
  if (velas.length < MIN_VELAS) return [];
  const sr = niveles ?? nivelesSR(velas.slice(-130));
  // Copias: los niveles rotos cambian de papel durante la proyección
  let resistencias = sr.resistencias.map((x) => ({ ...x }));
  let soportes = sr.soportes.map((x) => ({ ...x }));
  const rango = atr(velas);
  const fuerza = adx(velas);
  let drift = pendiente(velas.slice(-VENTANA_PENDIENTE).map((v) => v.c));
  let previo = velas[velas.length - 1].c;
  const out: VelaProyectada[] = [];
  for (const fecha of diasHabilesSiguientes(velas[velas.length - 1].fecha, n)) {
    const o = previo;
    let c = o + drift;
    const mecha = Math.max(0, (rango - Math.abs(c - o)) / 2);
    let h = Math.max(o, c) + mecha;
    let l = Math.min(o, c) - mecha;
    let evento: EventoProyeccion = 'SIN_NIVEL';
    let nivel: number | null = null;
    // Resistencia más cercana arriba que el máximo alcanza (con tolerancia de TOQUE_ATR)
    // Se cuenta que llega al nivel cuando el CIERRE proyectado queda a menos de TOQUE_ATR (la mecha sola no basta)
    const r = resistencias.filter((x) => x.precio > o && c >= x.precio - TOQUE_ATR * rango).sort((a, b) => a.precio - b.precio)[0];
    const s = soportes.filter((x) => x.precio < o && c <= x.precio + TOQUE_ATR * rango).sort((a, b) => b.precio - a.precio)[0];
    if (r && drift >= 0) {
      nivel = r.precio;
      if (fuerza >= ADX_RUPTURA && r.toques <= TOQUES_DEBIL) {
        // Ruptura: cierra arriba del nivel y la resistencia pasa a ser soporte
        evento = 'RUPTURA_R';
        c = Math.max(c, r.precio + TOQUE_ATR * rango);
        h = Math.max(h, c + mecha);
        resistencias = resistencias.filter((x) => x !== r);
        soportes = [...soportes, { ...r, tipo: 'SOPORTE' }];
      } else {
        // Rebote: la mecha toca el nivel, cierra abajo y las siguientes velas bajan
        evento = 'REBOTE_R';
        h = r.precio;
        c = Math.min(c, r.precio - TOQUE_ATR * rango);
        l = Math.min(l, Math.min(o, c) - mecha);
        drift = -REBOTE_ATR * rango;
      }
    } else if (s && drift <= 0) {
      nivel = s.precio;
      if (fuerza >= ADX_RUPTURA && s.toques <= TOQUES_DEBIL) {
        evento = 'RUPTURA_S';
        c = Math.min(c, s.precio - TOQUE_ATR * rango);
        l = Math.min(l, c - mecha);
        soportes = soportes.filter((x) => x !== s);
        resistencias = [...resistencias, { ...s, tipo: 'RESISTENCIA' }];
      } else {
        evento = 'REBOTE_S';
        l = s.precio;
        c = Math.max(c, s.precio + TOQUE_ATR * rango);
        h = Math.max(h, Math.max(o, c) + mecha);
        drift = REBOTE_ATR * rango;
      }
    }
    h = Math.max(h, o, c);
    l = Math.min(l, o, c);
    const texto = evento === 'SIN_NIVEL' ? 'sin nivel cerca'
      : `${evento.startsWith('REBOTE') ? 'rebote en' : 'ruptura de'} ${evento.endsWith('R') ? 'R' : 'S'} ${r2(nivel!).toFixed(2)}`;
    out.push({ fecha, o: r2(o), h: r2(h), l: r2(l), c: r2(c), evento, nivel, texto });
    previo = c;
    drift *= AMORTIGUAR;
  }
  return out;
};

export interface BacktestProyeccion {
  /** Veces que se probó (puntos de inicio del pasado) */
  pruebas: number;
  /** % de veces que la dirección al día 10 (sube/baja contra el inicio) coincidió con la real */
  aciertoDireccion: number;
  /** Error medio del cierre del día 10, en % del precio */
  errorMedioPct: number;
  /** Error medio del cierre del día 10, en ATRs */
  errorMedioAtr: number;
  /** De los rebotes/rupturas proyectados, % que de verdad pasaron en esos 10 días reales */
  aciertoEventos: number | null;
  eventos: number;
}

/** Cada cuántas velas se toma un punto de inicio del pasado [Equipo]: cada 5 = una vez por semana. */
export const PASO_BACKTEST = 5;

/**
 * Backtest: desde cada punto del pasado (cada PASO_BACKTEST velas, con MIN_VELAS de historia antes) proyecta 10 velas
 * SOLO con los datos de ese momento y lo compara con las 10 velas reales que siguieron.
 * Un rebote en R "pasó" si el máximo real llegó al nivel (± TOQUE_ATR) y el cierre del día 10 quedó abajo del nivel;
 * una ruptura de R "pasó" si algún cierre real quedó arriba del nivel (y al revés para soportes).
 */
export const backtestProyeccion = (velas: Vela[], n = VELAS_PROYECCION): BacktestProyeccion | null => {
  let pruebas = 0;
  let aciertos = 0;
  let errPct = 0;
  let errAtr = 0;
  let eventos = 0;
  let eventosOk = 0;
  for (let i = MIN_VELAS; i + n < velas.length; i += PASO_BACKTEST) {
    const pasado = velas.slice(0, i);
    const proy = proyectarVelas(pasado, undefined, n);
    if (proy.length < n) continue;
    const reales = velas.slice(i, i + n);
    const inicio = pasado[pasado.length - 1].c;
    const finReal = reales[n - 1].c;
    const finProy = proy[n - 1].c;
    const rango = atr(pasado);
    pruebas++;
    if (Math.sign(finProy - inicio) === Math.sign(finReal - inicio)) aciertos++;
    errPct += Math.abs(finProy - finReal) / finReal;
    errAtr += rango > 0 ? Math.abs(finProy - finReal) / rango : 0;
    for (const e of proy.filter((x) => x.evento !== 'SIN_NIVEL')) {
      eventos++;
      const k = e.nivel!;
      const tol = TOQUE_ATR * rango;
      const maxReal = Math.max(...reales.map((v) => v.h));
      const minReal = Math.min(...reales.map((v) => v.l));
      const ok = e.evento === 'REBOTE_R' ? maxReal >= k - tol && finReal < k
        : e.evento === 'REBOTE_S' ? minReal <= k + tol && finReal > k
          : e.evento === 'RUPTURA_R' ? reales.some((v) => v.c > k)
            : reales.some((v) => v.c < k);
      if (ok) eventosOk++;
    }
  }
  if (!pruebas) return null;
  return {
    pruebas,
    aciertoDireccion: aciertos / pruebas,
    errorMedioPct: errPct / pruebas,
    errorMedioAtr: errAtr / pruebas,
    aciertoEventos: eventos ? eventosOk / eventos : null,
    eventos,
  };
};
