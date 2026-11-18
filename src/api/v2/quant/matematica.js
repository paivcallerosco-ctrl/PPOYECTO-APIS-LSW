// Matemática pura compartida por los cores (indicadores, técnico y los demás): helpers numéricos y la EMA.
// Los cores NO se importan entre sí: lo que necesitan en común vive aquí, sin lógica de ningún core.

export const ultimo = (xs) => xs[xs.length - 1];
export const finito = (x) => typeof x === 'number' && Number.isFinite(x);
export const r2 = (x) => (finito(x) ? Number(x.toFixed(2)) : null);
export const r4 = (x) => (finito(x) ? Number(x.toFixed(4)) : null);
export const limitar = (x, min = -1, max = 1) => Math.min(max, Math.max(min, x));
export const barrasValidas = (barras) => (barras ?? []).filter((b) => finito(b?.c) && finito(b?.h) && finito(b?.l));

// ---------- Promedio exponencial ----------

// Serie completa de la EMA (arranca con la SMA de los primeros n valores). null en las posiciones sin datos.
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
