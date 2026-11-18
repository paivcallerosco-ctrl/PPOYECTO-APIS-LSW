// =====================================================================================================
// ARCHIVO: quant/matematica.js  →  HERRAMIENTAS DE MATEMÁTICAS QUE COMPARTEN LOS CORES
// QUÉ: funciones chiquitas (redondear, recortar, último dato, media exponencial) que usan varios cores.
// POR QUÉ: el profe pidió cores independientes (que no se importen entre sí). Lo que todos necesitan
//          se pone aquí, en un lugar neutro, y así ningún core depende de otro.
// =====================================================================================================
// Matemática pura compartida por los cores (indicadores, técnico y los demás): helpers numéricos y la EMA.
// Los cores NO se importan entre sí: lo que necesitan en común vive aquí, sin lógica de ningún core.

// ultimo(xs): regresa el último elemento de la lista (el dato más reciente). Ej. ultimo([3, 5, 9]) = 9.
export const ultimo = (xs) => xs[xs.length - 1];
// finito(x): true solo si x es un número normal (no null, no texto, no NaN, no infinito).
//   Sirve para no hacer cuentas con datos rotos que vengan del broker.
export const finito = (x) => typeof x === 'number' && Number.isFinite(x);
// r2(x) y r4(x): redondean a 2 o 4 decimales para mostrar. Si x no es número regresan null.
//   Ej. r2(3.14159) = 3.14 y r4(3.14159) = 3.1416. Los precios van con 2; MACD y porcentajes con 4.
export const r2 = (x) => (finito(x) ? Number(x.toFixed(2)) : null);
export const r4 = (x) => (finito(x) ? Number(x.toFixed(4)) : null);
// limitar(x, min, max): recorta x para que no se salga del rango. Por defecto de −1 a +1.
//   Ej. limitar(1.7) = 1, limitar(−3) = −1, limitar(0.4) = 0.4. Se usa para las escalas −1..+1 de los cores.
export const limitar = (x, min = -1, max = 1) => Math.min(max, Math.max(min, x));
// barrasValidas(barras): se queda solo con las velas que traen cierre (c), máximo (h) y mínimo (l) válidos.
//   "barras ?? []" = si no llegó nada, usa una lista vacía para no tronar.
export const barrasValidas = (barras) => (barras ?? []).filter((b) => finito(b?.c) && finito(b?.h) && finito(b?.l));

// ---------- Promedio exponencial ----------

// Serie completa de la EMA (arranca con la SMA de los primeros n valores). null en las posiciones sin datos.
// serieEMA(valores, n): media móvil EXPONENCIAL de n días, calculada para cada día de la serie.
//   QUÉ: un promedio que le da más peso a los días recientes que a los viejos.
//   FÓRMULA (estándar de análisis técnico):
//     k = 2 / (n + 1)                         → peso del día de hoy. Ej. n = 20 → k = 2/21 ≈ 0.095 (9.5%).
//     EMA de hoy = precio de hoy × k + EMA de ayer × (1 − k)
//     La primera EMA es el promedio simple (SMA) de los primeros n valores, porque no hay "EMA de ayer".
//   EJEMPLO (n = 3, k = 0.5): valores 10, 11, 12, 15 → primera EMA = (10+11+12)/3 = 11
//     → siguiente = 15 × 0.5 + 11 × 0.5 = 13.
//   VARIABLES: salida = un valor por día (null en los primeros n − 1, donde todavía no hay EMA);
//     k = peso del día nuevo; ema = valor que se va arrastrando día con día.
export const serieEMA = (valores, n) => {
    const salida = new Array(valores.length).fill(null);
    if (valores.length < n) return salida;
    const k = 2 / (n + 1);
    let ema = valores.slice(0, n).reduce((a, b) => a + b, 0) / n;
    salida[n - 1] = ema;
    for (let i = n; i < valores.length; i++) {
        ema = valores[i] * k + ema * (1 - k);
        salida[i] = ema;
    }
    return salida;
};
