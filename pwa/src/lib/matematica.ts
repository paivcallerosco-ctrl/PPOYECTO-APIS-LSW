// =====================================================================================================
// ARCHIVO: pwa/src/lib/matematica.ts  →  MATEMÁTICA COMPARTIDA DE LOS CORES DE LA GRÁFICA
// -----------------------------------------------------------------------------------------------------
// LO USAN: ZAID (Soportes y resistencias, Tendencia) y CUATE (Indicadores); también analisis.ts (HV20).
// QUÉ HACE: promedios, rango verdadero (ATR) y volatilidad histórica. Los cores NO se importan entre sí: lo que
// necesitan en común vive aquí, así cada core es independiente.
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================
import type { Vela } from '../types/screener';

// sma (media móvil simple): promedio de los últimos n valores. Las primeras n−1 posiciones regresan null porque
// todavía no hay n datos. Se usa con n = 20 y n = 50 para las líneas amarilla y morada de la gráfica.
export const sma = (xs: number[], n: number): (number | null)[] =>
  xs.map((_, i) => (i + 1 < n ? null : xs.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));

// ema (media móvil exponencial): da más peso a los datos recientes.
// k = 2 / (n + 1) [Estándar]: con n = 12, cada día nuevo pesa 15.4% y el promedio anterior 84.6%.
// La usan el MACD (12, 26 y 9) y el ADX.
export const ema = (xs: number[], n: number): number[] => {
  const k = 2 / (n + 1);
  const out: number[] = [];
  xs.forEach((x, i) => out.push(i === 0 ? x : x * k + out[i - 1] * (1 - k)));
  return out;
};

// atr (Average True Range, Wilder) [Estándar, n = 14]: cuánto se mueve la acción al día, en dólares.
// Rango verdadero de cada día = el mayor de: (máximo − mínimo), |máximo − cierre anterior|, |mínimo − cierre anterior|
// (así cuenta los saltos de un día a otro). ATR = promedio de los últimos 14 rangos verdaderos.
export const atr = (velas: Vela[], n = 14): number => {
  const tr = velas.slice(1).map((v, i) => Math.max(v.h - v.l, Math.abs(v.h - velas[i].c), Math.abs(v.l - velas[i].c)));
  const ult = tr.slice(-n);
  return ult.reduce((a, b) => a + b, 0) / ult.length;
};

/** Volatilidad histórica anualizada con rendimientos logarítmicos. */
// volHistorica (HV) [Estándar]: desviación estándar de los rendimientos logarítmicos diarios ln(hoy/ayer) de los
// últimos n días (n = 20 → HV20), multiplicada por √252 para pasarla a anual (252 = días hábiles de un año).
// Ejemplo: 0.501 = la acción se mueve como 50.1% al año. Se divide entre (n − 1) porque es una muestra.
export const volHistorica = (cierres: number[], n = 20): number => {
  const r = cierres.slice(-n - 1).map((c, i, a) => (i === 0 ? 0 : Math.log(c / a[i - 1]))).slice(1);
  const media = r.reduce((a, b) => a + b, 0) / r.length;
  const varianza = r.reduce((a, b) => a + (b - media) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varianza * 252);
};

// VELAS_CONFIRMACION = 2 [Equipo] · "confirmación de tendencia": una señal de cruce NO se marca en la vela del cruce,
// sino N velas después y solo si el cruce se sostuvo todas esas velas (la línea rápida sigue del mismo lado de la
// lenta). Si se regresa antes, era ruido y no hay señal. Se entra 2 velas más tarde, pero se evitan los cruces falsos
// cuando las medias van pegadas. La usan los cruces de medias (tendencia.ts) y del MACD (indicadores.ts); la gráfica,
// la bitácora y los contratos históricos que la bitácora pide al backend usan estas mismas señales.
export const VELAS_CONFIRMACION = 2;

/**
 * Vela de confirmación de un cruce en `idx`: idx + n si `sigue(k)` es verdadero en TODAS las velas idx…idx+n y esa
 * vela ya existe; null si el cruce se deshizo antes o todavía no pasan n velas (señal pendiente).
 */
export const confirmar = (idx: number, n: number, total: number, sigue: (k: number) => boolean): number | null => {
  if (idx + n >= total) return null;
  for (let k = idx; k <= idx + n; k++) if (!sigue(k)) return null;
  return idx + n;
};
