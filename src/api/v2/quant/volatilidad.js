// =====================================================================================================
// ARCHIVO: quant/volatilidad.js  →  CORE DE VOLATILIDAD HISTÓRICA (HV)
// QUÉ: mide cuánto se ha movido la acción en los últimos días, como porcentaje anual.
// POR QUÉ: si la volatilidad implícita (lo que cobran las opciones) es mayor que la histórica (lo que de
//          verdad se mueve), las opciones están caras y conviene venderlas (Wheel); si es menor, conviene
//          comprarlas (Gamma Scalping).
// =====================================================================================================
// Core de volatilidad histórica (matemática pura: sin Express, sin base de datos, sin broker).
// Antes estaba dentro de quant/gammaScalping.js y además copiada en los recomendadores del Wheel y del PMCC;
// ahora todas las estrategias la toman de aquí.
// Entrada: precios de cierre (o barras de Alpaca { h, l }) de la más vieja a la más nueva.

// 252 = días con bolsa abierta en un año (365 − fines de semana − ~9 festivos). Estándar de la industria.
//   Se usa para pasar una volatilidad DIARIA a ANUAL: anual = diaria × √252.
export const DIAS_HABILES_ANIO = 252;

// promedio(xs): suma todo y divide entre cuántos son. Ej. promedio([1, 2, 6]) = 3.
const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Rendimientos logarítmicos diarios: ln(cierre de hoy / cierre de ayer). Se saltan los precios no positivos.
// rendimientosLog: el cambio de cada día en forma de logaritmo: ln(cierre de hoy / cierre de ayer).
//   POR QUÉ logaritmo: los cambios en log se pueden sumar (subir 10% y bajar 10% no da 0 en %, en log sí
//   se compensa bien) y es lo que pide la fórmula estándar de volatilidad.
//   EJEMPLO: ayer 100, hoy 102 → ln(1.02) = 0.0198 (≈ 2%).
//   Se brinca días con precio 0 o negativo porque el logaritmo de eso no existe.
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
// volatilidadRealizada (HV "cierre a cierre"):
//   FÓRMULA: HV = desviación estándar de los rendimientos log × √252.
//     Desviación estándar MUESTRAL: se divide entre (cantidad − 1) y no entre la cantidad (corrección de Bessel),
//     porque 20 días son una muestra, no toda la historia.
//   EJEMPLO: si la desviación diaria es 0.02 (2%) → HV = 0.02 × √252 = 0.02 × 15.87 = 0.317 (31.7% anual).
//   VARIABLES: n = 20 días (≈ 1 mes de bolsa, la "HV20" que se ve en la pantalla) [estándar];
//     minimo = cuántos rendimientos se exigen; por defecto el 80% de n (16 de 20) [Equipo], para
//     aceptar que falten unos pocos días pero no calcular con casi nada.
//     m = promedio de los rendimientos; varianza = promedio de las distancias al cuadrado.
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
// volatilidadParkinson: otra forma de medir la volatilidad, usando el máximo y el mínimo de cada día.
//   ORIGEN: Michael Parkinson, 1980, "The Extreme Value Method for Estimating the Variance of the Rate of Return".
//   FÓRMULA: σ = √( Σ ln(máx/mín)² / (4 × ln 2 × días) × 252 )
//     El 4 × ln(2) ≈ 2.77 es la constante que sale de la demostración de Parkinson para que el resultado
//     sea comparable con la volatilidad normal.
//   POR QUÉ: mide el movimiento DENTRO del día, que es el que aprovecha Gamma Scalping al reajustar.
//   EJEMPLO de un día: máximo 103, mínimo 100 → ln(1.03)² = 0.0296² ≈ 0.000874.
//   VARIABLES: b = las últimas n velas válidas (máx ≥ mín > 0); suma = Σ ln(h/l)².
export const volatilidadParkinson = (barras, n = 20) => {
    if (!Array.isArray(barras)) return null;
    const b = barras.slice(-n).filter((x) => x && x.h > 0 && x.l > 0 && x.h >= x.l);

    if (b.length < Math.max(2, Math.floor(n * 0.8))) return null;
    const suma = b.reduce((a, x) => a + Math.log(x.h / x.l) ** 2, 0);

    return Math.sqrt((suma / (4 * Math.log(2) * b.length)) * DIAS_HABILES_ANIO);
};