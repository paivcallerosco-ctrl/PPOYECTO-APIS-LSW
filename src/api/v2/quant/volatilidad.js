// Core de volatilidad histórica (matemática pura: sin Express, sin base de datos, sin broker).
// Antes estaba dentro de quant/gammaScalping.js y además copiada en los recomendadores del Wheel y del PMCC;
// ahora todas las estrategias la toman de aquí.
// Entrada: precios de cierre (o barras de Alpaca { h, l }) de la más vieja a la más nueva.

export const DIAS_HABILES_ANIO = 252;

const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Rendimientos logarítmicos diarios: ln(cierre de hoy / cierre de ayer). Se saltan los precios no positivos.
export const rendimientosLog = (cierres) => {
    const rend = [];

    for (let i = 1; i < cierres.length; i++) {
        if (!(cierres[i] > 0) || !(cierres[i - 1] > 0)) continue;
        rend.push(Math.log(cierres[i] / cierres[i - 1]));
    }

    return rend;
};

// Volatilidad histórica anualizada (cierre a cierre) de los últimos `n` rendimientos. null si faltan datos.
// `minimo`: cuántos rendimientos se exigen como mínimo (por defecto el 80% de n, y al menos 2).
// Fórmula: desviación estándar muestral de los rendimientos × √252.
export const volatilidadRealizada = (cierres, n = 20, minimo = Math.max(2, Math.floor(n * 0.8))) => {
    if (!Array.isArray(cierres)) return null;
    const rend = rendimientosLog(cierres.slice(-(n + 1)));

    if (rend.length < Math.max(2, minimo)) return null;
    const m = promedio(rend);
    const varianza = rend.reduce((a, x) => a + (x - m) ** 2, 0) / (rend.length - 1);

    return Math.sqrt(varianza * DIAS_HABILES_ANIO);
};

// Estimador de Parkinson (usa máximo y mínimo del día): captura el movimiento DENTRO del día, que es el que
// realmente se puede escalpear. Barras de Alpaca: { h, l }. null si faltan datos.
export const volatilidadParkinson = (barras, n = 20) => {
    if (!Array.isArray(barras)) return null;
    const b = barras.slice(-n).filter((x) => x && x.h > 0 && x.l > 0 && x.h >= x.l);

    if (b.length < Math.max(2, Math.floor(n * 0.8))) return null;
    const suma = b.reduce((a, x) => a + Math.log(x.h / x.l) ** 2, 0);

    return Math.sqrt((suma / (4 * Math.log(2) * b.length)) * DIAS_HABILES_ANIO);
};