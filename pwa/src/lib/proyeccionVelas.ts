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
//   4. RANGO PROBABLE (80%): nadie sabe el camino exacto, así que alrededor de cada vela se dibuja la zona donde el
//      cierre real cayó 8 de cada 10 veces en la historia de ESA empresa. Ancho = volatilidad diaria (HV20 / √252)
//      × √días [Estándar: la incertidumbre crece con la raíz del tiempo] × los errores reales del backtest (cuantiles
//      8% y 92%, ver CUANTIL_BAJO). Si hay reporte de resultados en las próximas 2 semanas y la IV de Alpaca es mayor, se usa la IV
//      (las opciones ya traen el brinco del reporte).
//   5. QUÉ MODELO USAR lo decide el backtest de la misma empresa (se usa el que menos se equivocó): seguir 100%, 50% o
//      0% de la tendencia con soportes/resistencias, o "se queda igual" sin S/R. Si en esa empresa los S/R y la tendencia
//      no ayudaron a atinarle, gana "se queda igual" (lo honesto: la mejor apuesta es que siga cerca de donde está).
// Backtest "sin trampa" (walk-forward): desde cada punto del pasado proyecta SOLO con los datos de ese momento, y la
// tendencia y el rango se eligen solo con pruebas cuyo resultado ya se conocía. Así el % que se muestra es el que
// habría tenido la proyección de verdad. Se compara contra "el precio se queda igual" para saber si aporta algo.
// Es una proyección para ilustrar escenarios con S/R, NO un pronóstico. No cambia ningún core ni calificación.
// FIC: 2-week projected candles (trend slope, ATR, S/R barriers) plus an 80% range calibrated by a walk-forward backtest.
import type { Nivel, Vela } from '../types/screener';
import { atr, volHistorica } from './matematica';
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

/** Modelos que compite el backtest: peso = fracción de la tendencia que se sigue; sr = si los S/R hacen rebotar/romper. */
export interface ModeloProyeccion { peso: number; sr: boolean }
export const MODELOS: ModeloProyeccion[] = [
  { peso: 0, sr: false }, // se queda igual (la comparación más simple)
  { peso: 0, sr: true },
  { peso: 0.5, sr: true },
  { peso: 1, sr: true }, // la proyección original
];
/** Nombre corto para la pantalla. */
export const nombreModelo = (m: ModeloProyeccion) =>
  !m.sr && m.peso === 0 ? 'se queda igual' : `${(m.peso * 100).toFixed(0)}% de la tendencia${m.sr ? ' + S/R' : ''}`;
/** Rango probable = 80% de los casos [Equipo]. */
export const COBERTURA_RANGO = 0.8;
/** Cuantiles de los errores del backtest que forman el rango: 8% y 92% [Equipo]. Con 20 a 70 pruebas los cuantiles
 * 10%/90% se quedan cortos (en 100 series simuladas con colas gordas y brincos por resultados el cierre cayó adentro solo
 * 76% de las veces); con 8%/92% cae ≈ 80%, que es lo que se promete. */
export const CUANTIL_BAJO = 0.08;
export const CUANTIL_ALTO = 0.92;
/** Sin historia para calibrar se usa la campana normal: ±1.2816 desviaciones dejan 80% adentro [Estándar]. */
export const Z_80 = 1.2816;
/** Pruebas con resultado conocido que se necesitan para calibrar el rango con la historia real [Equipo]. */
export const MIN_CALIBRAR = 20;
/** Para contar "dirección" la proyección debe moverse al menos 0.1 ATR; si casi no se mueve, no dice sube ni baja [Equipo]. */
export const UMBRAL_DIRECCION_ATR = 0.1;
/** Días naturales: un reporte de resultados a 14 días o menos cae dentro de las 2 semanas proyectadas. */
export const DIAS_RESULTADOS = 14;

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
  /** Rango probable del cierre de ese día (80% de los casos): de `bajo` a `alto` */
  bajo: number;
  alto: number;
}

/** Errores del backtest en "desviaciones": ln(real / proyectado) ÷ (σ diaria × √días). q8 = bajo, q92 = alto. */
export interface Cuantiles { bajo: number; alto: number }

export interface OpcionesProyeccion {
  /** Fracción de la pendiente que se sigue. Por defecto 1 = 100%. */
  peso?: number;
  /** false = sin rebotes ni rupturas en soportes/resistencias. Por defecto true. */
  sr?: boolean;
  /** Volatilidad diaria (desviación de ln(hoy/ayer)). Por defecto HV20 / √252 de las mismas velas. */
  volDiaria?: number;
  /** Cuantiles calibrados con el backtest. Por defecto la normal ±1.2816. */
  cuantiles?: Cuantiles | null;
}

/** Un brinco de un día (ej. reporte de resultados) se recorta a 4 desviaciones "robustas" antes de medir la HV20 [Equipo]. */
export const RECORTE_BRINCO = 4;

/**
 * Volatilidad diaria [Estándar]: HV20 anual ÷ √252 (ej.: HV 50% → 3.15% al día), pero sin dejar que UN solo brinco la
 * infle: cada rendimiento se recorta a ±RECORTE_BRINCO × σ robusta, con σ robusta = 1.4826 × MAD (mediana de las
 * desviaciones absolutas, la versión de la desviación estándar que no se deja jalar por un dato extremo [Estándar]).
 * Ej.: si NVDA subió 31% un día por una noticia, ese día ya no hace que las 2 semanas siguientes se vean el doble de anchas
 * (el brinco no se repite cada día). Si en verdad viene otro brinco (reporte), lo pone la IV (proyeccionCompleta).
 */
export const volDiaria = (velas: Vela[]): number => {
  const cierres = velas.slice(-21).map((x) => x.c);
  const r = cierres.slice(1).map((c, i) => Math.log(c / cierres[i]));
  if (r.length < 2) return 0;
  const med = cuantil(r, 0.5);
  const robusta = 1.4826 * cuantil(r.map((x) => Math.abs(x - med)), 0.5);
  const tope = RECORTE_BRINCO * robusta;
  const recortados = robusta > 0 ? r.map((x) => med + Math.max(-tope, Math.min(tope, x - med))) : r;
  const cerrados = recortados.reduce((acc, x) => [...acc, acc[acc.length - 1] * Math.exp(x)], [1]);
  const v = volHistorica(cerrados, 20) / Math.sqrt(252);
  return Number.isFinite(v) ? v : 0;
};

/** Cuantil q (0..1) con interpolación lineal de una lista de números. */
export const cuantil = (xs: number[], q: number): number => {
  const o = [...xs].sort((a, b) => a - b);
  if (!o.length) return 0;
  const k = (o.length - 1) * q;
  const i = Math.floor(k);
  return o[i] + (o[Math.min(i + 1, o.length - 1)] - o[i]) * (k - i);
};

/** Cuantiles 8% y 92% de los errores; el proyectado siempre queda dentro (bajo ≤ 0 ≤ alto). */
export const cuantilesDe = (residuos: number[]): Cuantiles => ({
  bajo: Math.min(0, cuantil(residuos, CUANTIL_BAJO)),
  alto: Math.max(0, cuantil(residuos, CUANTIL_ALTO)),
});

const NORMAL: Cuantiles = { bajo: -Z_80, alto: Z_80 };

/** Distribución normal acumulada Φ(x) (aproximación de Abramowitz y Stegun 7.1.26, error < 1.5e-7). */
export const normalAcum = (x: number): number => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
};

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
export const proyectarVelas = (velas: Vela[], niveles?: { soportes: Nivel[]; resistencias: Nivel[] }, n = VELAS_PROYECCION, op: OpcionesProyeccion = {}): VelaProyectada[] => {
  if (velas.length < MIN_VELAS) return [];
  const sr = op.sr === false ? { soportes: [], resistencias: [] } : niveles ?? nivelesSR(velas.slice(-130));
  // Copias: los niveles rotos cambian de papel durante la proyección
  let resistencias = sr.resistencias.map((x) => ({ ...x }));
  let soportes = sr.soportes.map((x) => ({ ...x }));
  const rango = atr(velas);
  const fuerza = adx(velas);
  let drift = (op.peso ?? 1) * pendiente(velas.slice(-VENTANA_PENDIENTE).map((v) => v.c));
  const sigma = op.volDiaria ?? volDiaria(velas);
  const q = op.cuantiles ?? NORMAL;
  let previo = velas[velas.length - 1].c;
  let dia = 0;
  const out: VelaProyectada[] = [];
  for (const fecha of diasHabilesSiguientes(velas[velas.length - 1].fecha, n)) {
    dia += 1;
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
    // Rango probable del cierre: crece con √días (a 4 días es el doble de ancho que a 1 día)
    const ancho = sigma * Math.sqrt(dia);
    out.push({ fecha, o: r2(o), h: r2(h), l: r2(l), c: r2(c), evento, nivel, texto, bajo: r2(c * Math.exp(q.bajo * ancho)), alto: r2(c * Math.exp(q.alto * ancho)) });
    previo = c;
    drift *= AMORTIGUAR;
  }
  return out;
};

export interface BacktestProyeccion {
  /** Veces que se probó (puntos de inicio del pasado) */
  pruebas: number;
  /** % de veces que la dirección al día 10 (sube/baja contra el inicio) coincidió con la real; null si nunca marcó dirección */
  aciertoDireccion: number | null;
  /** Pruebas en las que la proyección sí marcó dirección (se movió ≥ UMBRAL_DIRECCION_ATR) */
  pruebasDireccion: number;
  /** Error medio del cierre del día 10, en % del precio */
  errorMedioPct: number;
  /** Error medio del cierre del día 10, en ATRs */
  errorMedioAtr: number;
  /** Error medio si se hubiera dicho "el precio se queda igual" (la comparación más simple) */
  errorIgualPct: number;
  /** De los rebotes/rupturas proyectados, % que de verdad pasaron en esos 10 días reales */
  aciertoEventos: number | null;
  eventos: number;
  /** % de veces que el cierre real del día 10 cayó dentro del rango probable (debe salir cerca de 80%) */
  coberturaRango: number | null;
  pruebasRango: number;
  /** Modelo que se usa hoy (el que menos se equivocó en TODAS las pruebas) */
  modelo: ModeloProyeccion;
  errorPorModelo: { modelo: ModeloProyeccion; errorPct: number }[];
  /** Rango calibrado con la historia (null si hay menos de MIN_CALIBRAR pruebas: se usa la normal) */
  cuantiles: Cuantiles | null;
  /** Errores en desviaciones con la tendencia elegida (para la probabilidad de subir) */
  residuos: number[];
}

/** Cada cuántas velas se toma un punto de inicio del pasado [Equipo]: cada 5 = una vez por semana. */
export const PASO_BACKTEST = 5;

interface Punto { i: number; err: number[]; res: number[] }

/** Índice del modelo con menor error total; sin pruebas conocidas, "se queda igual" (lo más prudente). */
const elegirModelo = (puntos: Punto[]): number => {
  if (!puntos.length) return 0;
  let mejor = 0;
  let menor = Infinity;
  MODELOS.forEach((_, k) => {
    const e = puntos.reduce((s, p) => s + p.err[k], 0);
    if (e < menor - 1e-12) { menor = e; mejor = k; }
  });
  return mejor;
};

/**
 * Backtest walk-forward: desde cada punto del pasado (cada PASO_BACKTEST velas, con MIN_VELAS de historia antes) proyecta
 * 10 velas SOLO con los datos de ese momento y lo compara con las 10 velas reales que siguieron. En cada punto la
 * tendencia y el rango se eligen solo con las pruebas cuyo resultado ya se conocía (terminaron antes de ese día).
 * Un rebote en R "pasó" si el máximo real llegó al nivel (± TOQUE_ATR) y el cierre del día 10 quedó abajo del nivel;
 * una ruptura de R "pasó" si algún cierre real quedó arriba del nivel (y al revés para soportes).
 */
export const backtestProyeccion = (velas: Vela[], n = VELAS_PROYECCION): BacktestProyeccion | null => {
  const puntos: Punto[] = [];
  let aciertos = 0;
  let conDireccion = 0;
  let errPct = 0;
  let errAtr = 0;
  let errIgual = 0;
  let eventos = 0;
  let eventosOk = 0;
  let dentro = 0;
  let pruebasRango = 0;
  for (let i = MIN_VELAS; i + n <= velas.length; i += PASO_BACKTEST) {
    const pasado = velas.slice(0, i);
    const sr = nivelesSR(pasado.slice(-130));
    const sigma = volDiaria(pasado);
    const proys = MODELOS.map((m) => proyectarVelas(pasado, sr, n, { ...m, volDiaria: sigma }));
    if (proys[0].length < n) continue;
    const reales = velas.slice(i, i + n);
    const inicio = pasado[pasado.length - 1].c;
    const finReal = reales[n - 1].c;
    const rango = atr(pasado);
    const raiz = sigma * Math.sqrt(n);
    const err = proys.map((p) => Math.abs(p[n - 1].c - finReal) / finReal);
    const res = proys.map((p) => (raiz > 0 ? Math.log(finReal / p[n - 1].c) / raiz : 0));
    // Lo que se sabía ese día: pruebas cuyas 10 velas reales ya habían terminado
    const conocidos = puntos.filter((p) => p.i + n <= i);
    const k = elegirModelo(conocidos);
    const proy = proys[k];
    const finProy = proy[n - 1].c;
    errPct += err[k];
    errAtr += rango > 0 ? Math.abs(finProy - finReal) / rango : 0;
    errIgual += Math.abs(inicio - finReal) / finReal;
    if (Math.abs(finProy - inicio) >= UMBRAL_DIRECCION_ATR * rango) {
      conDireccion++;
      if (Math.sign(finProy - inicio) === Math.sign(finReal - inicio)) aciertos++;
    }
    if (conocidos.length >= MIN_CALIBRAR) {
      const q = cuantilesDe(conocidos.map((p) => p.res[k]));
      pruebasRango++;
      if (res[k] >= q.bajo && res[k] <= q.alto) dentro++;
    }
    for (const e of proy.filter((x) => x.evento !== 'SIN_NIVEL')) {
      eventos++;
      const nv = e.nivel!;
      const tol = TOQUE_ATR * rango;
      const maxReal = Math.max(...reales.map((v) => v.h));
      const minReal = Math.min(...reales.map((v) => v.l));
      const ok = e.evento === 'REBOTE_R' ? maxReal >= nv - tol && finReal < nv
        : e.evento === 'REBOTE_S' ? minReal <= nv + tol && finReal > nv
          : e.evento === 'RUPTURA_R' ? reales.some((v) => v.c > nv)
            : reales.some((v) => v.c < nv);
      if (ok) eventosOk++;
    }
    puntos.push({ i, err, res });
  }
  const pruebas = puntos.length;
  if (!pruebas) return null;
  const kFinal = elegirModelo(puntos);
  const residuos = puntos.map((p) => p.res[kFinal]);
  return {
    pruebas,
    aciertoDireccion: conDireccion ? aciertos / conDireccion : null,
    pruebasDireccion: conDireccion,
    errorMedioPct: errPct / pruebas,
    errorMedioAtr: errAtr / pruebas,
    errorIgualPct: errIgual / pruebas,
    aciertoEventos: eventos ? eventosOk / eventos : null,
    eventos,
    coberturaRango: pruebasRango ? dentro / pruebasRango : null,
    pruebasRango,
    modelo: MODELOS[kFinal],
    errorPorModelo: MODELOS.map((modelo, k) => ({ modelo, errorPct: puntos.reduce((s, p) => s + p.err[k], 0) / pruebas })),
    cuantiles: pruebas >= MIN_CALIBRAR ? cuantilesDe(residuos) : null,
    residuos,
  };
};

export interface ProyeccionCompleta {
  velas: VelaProyectada[];
  backtest: BacktestProyeccion | null;
  /** Modelo que se usó (lo eligió el backtest) */
  modelo: ModeloProyeccion;
  /** Probabilidad de que el cierre del día 10 quede arriba del cierre de hoy (según los errores reales del backtest) */
  probSubir: number | null;
  /** Volatilidad diaria usada para el rango y de dónde salió */
  volDiaria: number;
  volFuente: 'HV20' | 'IV';
  /** Hay reporte de resultados dentro de las 2 semanas (el precio puede brincar más) */
  resultadosEnVentana: boolean;
}

/**
 * Todo junto, lo que usa la pantalla: backtest → tendencia y rango calibrados → 10 velas con su rango probable →
 * probabilidad de terminar arriba de hoy. contexto.ivAnual = IV de Alpaca (decimal) y diasAResultados = días al reporte.
 */
export const proyeccionCompleta = (
  velas: Vela[],
  niveles?: { soportes: Nivel[]; resistencias: Nivel[] },
  contexto: { ivAnual?: number | null; diasAResultados?: number | null } = {},
  n = VELAS_PROYECCION,
): ProyeccionCompleta => {
  const backtest = backtestProyeccion(velas, n);
  const modelo = backtest?.modelo ?? MODELOS[MODELOS.length - 1];
  const hv = volDiaria(velas);
  const d = contexto.diasAResultados;
  const resultadosEnVentana = d != null && d >= 0 && d <= DIAS_RESULTADOS;
  const ivDiaria = contexto.ivAnual && contexto.ivAnual > 0 ? contexto.ivAnual / Math.sqrt(252) : 0;
  const usarIv = resultadosEnVentana && ivDiaria > hv;
  const sigma = usarIv ? ivDiaria : hv;
  const proy = proyectarVelas(velas, niveles, n, { ...modelo, volDiaria: sigma, cuantiles: backtest?.cuantiles });
  let probSubir: number | null = null;
  if (proy.length === n && sigma > 0) {
    const inicio = velas[velas.length - 1].c;
    const fin = proy[n - 1].c;
    const raiz = sigma * Math.sqrt(n);
    probSubir = backtest?.cuantiles
      ? backtest.residuos.filter((r) => fin * Math.exp(r * raiz) > inicio).length / backtest.residuos.length
      : normalAcum(Math.log(fin / inicio) / raiz);
  }
  return { velas: proy, backtest, modelo, probSubir, volDiaria: sigma, volFuente: usarIv ? 'IV' : 'HV20', resultadosEnVentana };
};
