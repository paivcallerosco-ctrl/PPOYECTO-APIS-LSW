// =====================================================================================================
// ARCHIVO: pwa/src/lib/tendencia.ts  →  CORE DE TENDENCIA Y CRUCES
// -----------------------------------------------------------------------------------------------------
// EXPONE: ZAID · importancia 8. La calificación por estrategia está en lib/cores.ts → "CORE: Tendencia y cruces".
// QUÉ HACE: dice si la acción sube, baja o va de lado (media de 20 días contra la de 50), marca los cruces de
// COMPRA y VENTA, mide la fuerza de la tendencia (ADX 14) y qué tan estirado está el precio (Bollinger 20/2).
// Solo usa matemática compartida (ema); no importa otro core.
// EN PANTALLA: línea amarilla (SMA20), morada (SMA50) y círculos COMPRA ▲ / VENTA ▼ donde se cruzan.
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================
import type { Cruce, Vela } from '../types/screener';
import { VELAS_CONFIRMACION, confirmar, ema } from './matematica';

/** Parámetros fijos que la interfaz muestra tal cual. */
// Parámetros fijos [Estándar]: media corta 20 días (~1 mes bursátil), media larga 50 (~2.5 meses), ADX 14
// (Wilder) y Bollinger 20 días con 2 desviaciones estándar (John Bollinger). La interfaz los muestra tal cual.
export const PARAMETROS_TENDENCIA = { mediaCorta: 20, mediaLarga: 50, adx: 14, bollinger: { periodo: 20, desviaciones: 2 } } as const;

// adx (Average Directional Index, Wilder) [Estándar, n = 14]: fuerza de la tendencia de 0 a 100, sin importar si sube
// o baja. Menos de 20 = sin tendencia, 20–25 = débil, 25 o más = con fuerza, 50 o más = muy fuerte.
//   +DM = cuánto subió el máximo (si subió más de lo que bajó el mínimo); −DM = cuánto bajó el mínimo.
//   TR  = rango verdadero (igual que en el ATR).
//   +DI = 100 × +DM suavizado / TR suavizado; −DI igual con −DM.
//   DX  = 100 × |+DI − −DI| / (+DI + −DI); ADX = DX suavizado.
// El suavizado de Wilder con n = 14 equivale a una EMA de 2n − 1 = 27 periodos (por eso ema(xs, n * 2 - 1)).
export const adx = (velas: Vela[], n = 14): number => {
  const dmMas: number[] = [];
  const dmMenos: number[] = [];
  const tr: number[] = [];
  for (let i = 1; i < velas.length; i++) {
    const sube = velas[i].h - velas[i - 1].h;
    const baja = velas[i - 1].l - velas[i].l;
    dmMas.push(sube > baja && sube > 0 ? sube : 0);
    dmMenos.push(baja > sube && baja > 0 ? baja : 0);
    tr.push(Math.max(velas[i].h - velas[i].l, Math.abs(velas[i].h - velas[i - 1].c), Math.abs(velas[i].l - velas[i - 1].c)));
  }
  const suave = (xs: number[]) => ema(xs, n * 2 - 1);
  const trS = suave(tr);
  const mas = suave(dmMas).map((x, i) => (100 * x) / trS[i]);
  const menos = suave(dmMenos).map((x, i) => (100 * x) / trS[i]);
  const dx = mas.map((m, i) => (100 * Math.abs(m - menos[i])) / Math.max(m + menos[i], 1e-9));
  const serie = suave(dx);
  return serie[serie.length - 1];
};

// bollingerPctB [Estándar, 20 días y k = 2]: dónde está el precio dentro de las Bandas de Bollinger.
//   banda superior = media de 20 días + 2 × desviación estándar; inferior = media − 2 × desviación.
//   %B = (precio − banda inferior) / (superior − inferior): 0 = en la banda de abajo, 1 = en la de arriba, 0.5 = a la mitad.
export const bollingerPctB = (cierres: number[], n = 20, k = 2): number => {
  const ult = cierres.slice(-n);
  const media = ult.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(ult.reduce((a, b) => a + (b - media) ** 2, 0) / n);
  const sup = media + k * sd;
  const inf = media - k * sd;
  return (cierres[cierres.length - 1] - inf) / Math.max(sup - inf, 1e-9);
};

/** Tendencia −1…+1: 75% por la razón SMA20/SMA50 y 25% por si el precio está arriba o abajo de la SMA20. */
// puntajeTendencia: t de −1 (bajista fuerte) a +1 (alcista fuerte) [Equipo]:
//   75% = tanh((SMA20 / SMA50 − 1) × 12): si la SMA20 está 5% arriba de la SMA50 → tanh(0.6) ≈ 0.54 → aporta 0.40.
//         El × 12 hace que una separación de ~8% ya sea casi el máximo; tanh evita que pase de ±1.
//   25% = +0.25 si el precio está arriba de la SMA20, −0.25 si está abajo.
// Ejemplo RCL: t = 0.88 → alcista fuerte.
export const puntajeTendencia = (m20: number, m50: number, spot: number): number =>
  Math.max(-1, Math.min(1, Math.tanh((m20 / m50 - 1) * 12) * 0.75 + (spot > m20 ? 0.25 : -0.25)));

// FIC: Señales de cruce SMA20/SMA50 CONFIRMADAS: arriba = COMPRA, abajo = VENTA, marcadas VELAS_CONFIRMACION velas
// después del cruce (ver matematica.ts). FIC: Confirmed SMA20/SMA50 crossover signals.
// crucesMedias: COMPRA cuando la SMA20 pasa de estar abajo (o igual) a estar arriba de la SMA50; VENTA al revés.
// Se ignora un cruce a menos de 5 velas del cruce anterior [Equipo] para no marcar "ruido" cuando las medias van pegadas.
// La señal (idx) va en la vela de confirmación y solo si la SMA20 se quedó del mismo lado; idxCruce = vela del cruce.
// precio de la señal: mínimo de la vela de confirmación en COMPRA y máximo en VENTA (para dibujar el triángulo por fuera).
export const crucesMedias = (velas: Vela[], m20: (number | null)[], m50: (number | null)[], confirmacion = VELAS_CONFIRMACION): Cruce[] => {
  const out: Cruce[] = [];
  let ultimoCruce = -Infinity;
  const arriba = (k: number) => m20[k] != null && m50[k] != null && m20[k]! > m50[k]!;
  const abajo = (k: number) => m20[k] != null && m50[k] != null && m20[k]! < m50[k]!;
  for (let i = 1; i < velas.length; i++) {
    const a0 = m20[i - 1];
    const b0 = m50[i - 1];
    const a1 = m20[i];
    const b1 = m50[i];
    if (a0 == null || b0 == null || a1 == null || b1 == null) continue;
    const compra = a0 <= b0 && a1 > b1;
    const venta = a0 >= b0 && a1 < b1;
    if (!compra && !venta) continue;
    if (i - ultimoCruce < 5) continue;
    ultimoCruce = i;
    const j = confirmar(i, confirmacion, velas.length, compra ? arriba : abajo);
    if (j == null) continue;
    const despues = confirmacion ? ` y se sostuvo ${confirmacion} velas (confirmada el ${velas[j].fecha})` : '';
    out.push(compra
      ? { idx: j, idxCruce: i, tipo: 'COMPRA', precio: velas[j].l, motivo: `SMA20 cruzó arriba de SMA50 el ${velas[i].fecha}${despues}` }
      : { idx: j, idxCruce: i, tipo: 'VENTA', precio: velas[j].h, motivo: `SMA20 cruzó abajo de SMA50 el ${velas[i].fecha}${despues}` });
  }
  return out;
};
