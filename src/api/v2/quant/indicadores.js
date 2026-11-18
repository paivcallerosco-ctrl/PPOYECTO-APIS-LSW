// Core de INDICADORES (matemática pura: sin Express, sin base de datos, sin broker y sin importar otro core).
// Contiene solo RSI, MACD y ATR, con parámetros FIJOS (los de la guía §4.1.4) que la interfaz muestra tal cual.
// Entrada: barras diarias [{ o, h, l, c, v }] de la más vieja a la más nueva.
// Los indicadores usan precios PASADOS: describen el momentum, no predicen el precio.
import { barrasValidas, finito, limitar, r2, r4, serieEMA, ultimo } from './matematica.js';

// Parámetros fijos: no se cambian desde la interfaz, se escriben en ella para que el usuario sepa qué se calcula.
export const PARAMETROS_INDICADORES = Object.freeze({
    rsi: 14,
    macd: Object.freeze({ rapida: 12, lenta: 26, senal: 9 }),
    atr: 14,
});

// ---------- RSI (Wilder) ----------
// 0-100. > 70 sobrecompra, < 30 sobreventa. Sin cambios en el periodo = 50.
export const rsi = (cierres, n = 14) => {
    if (cierres.length < n + 1) return null;
    let ganancia = 0;
    let perdida = 0;
    for (let i = 1; i <= n; i++) {
        const d = cierres[i] - cierres[i - 1];
        if (d > 0) ganancia += d; else perdida -= d;
    }
    ganancia /= n;
    perdida /= n;
    for (let i = n + 1; i < cierres.length; i++) {
        const d = cierres[i] - cierres[i - 1];
        ganancia = (ganancia * (n - 1) + Math.max(d, 0)) / n;
        perdida = (perdida * (n - 1) + Math.max(-d, 0)) / n;
    }
    if (ganancia === 0 && perdida === 0) return 50;
    if (perdida === 0) return 100;
    return 100 - 100 / (1 + ganancia / perdida);
};

export const zonaRSI = (valor) => (valor >= 70 ? 'SOBRECOMPRA' : valor <= 30 ? 'SOBREVENTA' : 'NEUTRAL');

// ---------- MACD ----------
// línea = EMA12 − EMA26; señal = EMA9 de la línea; histograma = línea − señal.
export const macd = (cierres, rapida = 12, lenta = 26, senal = 9) => {
    if (cierres.length < lenta + senal) return null;
    const emaR = serieEMA(cierres, rapida);
    const emaL = serieEMA(cierres, lenta);
    const linea = cierres.map((_, i) => (emaR[i] != null && emaL[i] != null ? emaR[i] - emaL[i] : null));
    const validas = linea.filter((x) => x != null);
    const serieSenal = serieEMA(validas, senal);
    const hist = validas.map((x, i) => (serieSenal[i] != null ? x - serieSenal[i] : null)).filter((x) => x != null);
    if (hist.length < 2) return null;

    const actual = ultimo(hist);
    const previo = hist[hist.length - 2];
    const cruce = previo <= 0 && actual > 0 ? 'ALCISTA' : previo >= 0 && actual < 0 ? 'BAJISTA' : 'NINGUNO';

    return { linea: ultimo(validas), senal: ultimo(serieSenal), histograma: actual, cruce };
};

// ---------- ATR (Wilder) ----------
// Rango verdadero promedio: cuánto se mueve la acción en un día, en dólares. No dice la dirección.
// TR = máx(máx − mín, |máx − cierre previo|, |mín − cierre previo|); ATR = promedio de Wilder de los TR.
export const atr = (barras, n = 14) => {
    if (barras.length < n + 1) return null;
    const tr = [];
    for (let i = 1; i < barras.length; i++) {
        const { h, l } = barras[i];
        const cPrev = barras[i - 1].c;
        tr.push(Math.max(h - l, Math.abs(h - cPrev), Math.abs(l - cPrev)));
    }
    let valor = tr.slice(0, n).reduce((a, b) => a + b, 0) / n;
    for (let i = n; i < tr.length; i++) valor = (valor * (n - 1) + tr[i]) / n;
    return valor;
};

// ---------- Resumen del core ----------
// Cada componente se normaliza a [−1, 1] para que quien lo use (la calificación) vea qué aportó cada indicador:
//   RSI: 70 = +1, 30 = −1 · MACD: histograma de ±0.5% del precio = ±1. El ATR no suma: solo mide cuánto se mueve.
export const analizarIndicadores = (barras = []) => {
    const validas = barrasValidas(barras);
    const cierres = validas.map((b) => b.c);
    const precio = ultimo(cierres);
    const { rsi: nRsi, macd: p, atr: nAtr } = PARAMETROS_INDICADORES;

    const valorRSI = rsi(cierres, nRsi);
    const valorMACD = macd(cierres, p.rapida, p.lenta, p.senal);
    const valorATR = atr(validas, nAtr);

    const faltantes = [];
    if (valorRSI == null) faltantes.push('RSI');
    if (valorMACD == null) faltantes.push('MACD');
    if (valorATR == null) faltantes.push('ATR');

    const componentes = {};
    if (valorMACD && precio > 0) componentes.macd = limitar((valorMACD.histograma / precio) / 0.005);
    if (valorRSI != null) componentes.rsi = limitar((valorRSI - 50) / 20);

    const evidencia = [];
    if (valorRSI != null) evidencia.push(`RSI${nRsi} ${r2(valorRSI)} (${zonaRSI(valorRSI)}).`);
    if (valorMACD) {
        evidencia.push(`Histograma MACD ${valorMACD.histograma >= 0 ? 'positivo' : 'negativo'} (${r4(valorMACD.histograma)})`
            + (valorMACD.cruce !== 'NINGUNO' ? `, cruce ${valorMACD.cruce.toLowerCase()} reciente.` : '.'));
    }
    if (valorATR != null) evidencia.push(`ATR${nAtr} ${r2(valorATR)} dólares${precio > 0 ? ` (${r2((valorATR / precio) * 100)}% del precio)` : ''}.`);

    return {
        parametros: PARAMETROS_INDICADORES,
        precio: r2(precio),
        barras_usadas: validas.length,
        rsi14: valorRSI == null ? null : { valor: r2(valorRSI), zona: zonaRSI(valorRSI) },
        macd: valorMACD && {
            linea: r4(valorMACD.linea), senal: r4(valorMACD.senal), histograma: r4(valorMACD.histograma), cruce: valorMACD.cruce,
        },
        atr14: valorATR == null ? null : { valor: r2(valorATR), porcentaje_precio: precio > 0 ? r4(valorATR / precio) : null },
        componentes,
        degradado: faltantes.length > 0,
        faltantes,
        evidencia,
    };
};
