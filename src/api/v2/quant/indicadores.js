// Core de indicadores técnicos (matemática pura: sin Express, sin base de datos, sin broker).
// Parámetros por defecto de la guía (§4.1.4): RSI 14, MACD 12/26/9, EMA 20, ADX 14, Bollinger 20/2.
// Entrada: barras diarias de Alpaca [{ o, h, l, c, v }] de la más vieja a la más nueva.
// Los indicadores usan precios PASADOS: describen la tendencia y el momentum, no predicen el precio.

const ultimo = (xs) => xs[xs.length - 1];
const finito = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (finito(x) ? Number(x.toFixed(2)) : null);
const r4 = (x) => (finito(x) ? Number(x.toFixed(4)) : null);
const limitar = (x, min = -1, max = 1) => Math.min(max, Math.max(min, x));

// ---------- Promedios ----------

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

const zonaRSI = (valor) => (valor >= 70 ? 'SOBRECOMPRA' : valor <= 30 ? 'SOBREVENTA' : 'NEUTRAL');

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

// ---------- ADX, +DI, −DI (Wilder) ----------
// ADX mide la FUERZA de la tendencia (no la dirección); +DI y −DI dicen la dirección.
export const adx = (barras, n = 14) => {
    if (barras.length < 2 * n + 1) return null;
    const tr = [];
    const dmMas = [];
    const dmMenos = [];
    for (let i = 1; i < barras.length; i++) {
        const { h, l } = barras[i];
        const cPrev = barras[i - 1].c;
        const subida = h - barras[i - 1].h;
        const bajada = barras[i - 1].l - l;
        tr.push(Math.max(h - l, Math.abs(h - cPrev), Math.abs(l - cPrev)));
        dmMas.push(subida > bajada && subida > 0 ? subida : 0);
        dmMenos.push(bajada > subida && bajada > 0 ? bajada : 0);
    }

    // Suavizado de Wilder: primero la suma de n, luego S = S − S/n + valor
    let trS = tr.slice(0, n).reduce((a, b) => a + b, 0);
    let masS = dmMas.slice(0, n).reduce((a, b) => a + b, 0);
    let menosS = dmMenos.slice(0, n).reduce((a, b) => a + b, 0);
    const dx = [];
    let diMas = 0;
    let diMenos = 0;
    for (let i = n - 1; i < tr.length; i++) {
        if (i >= n) {
            trS = trS - trS / n + tr[i];
            masS = masS - masS / n + dmMas[i];
            menosS = menosS - menosS / n + dmMenos[i];
        }
        diMas = trS > 0 ? (100 * masS) / trS : 0;
        diMenos = trS > 0 ? (100 * menosS) / trS : 0;
        const suma = diMas + diMenos;
        dx.push(suma > 0 ? (100 * Math.abs(diMas - diMenos)) / suma : 0);
    }
    if (dx.length < n) return null;

    let valor = dx.slice(0, n).reduce((a, b) => a + b, 0) / n;
    for (let i = n; i < dx.length; i++) valor = (valor * (n - 1) + dx[i]) / n;

    return { adx: valor, di_mas: diMas, di_menos: diMenos };
};

// Clasificación de la guía: < 20 sin tendencia, 20-25 débil, 25-50 fuerte, ≥ 50 muy fuerte
export const fuerzaADX = (valor) => (valor < 20 ? 'SIN_TENDENCIA' : valor < 25 ? 'DEBIL' : valor < 50 ? 'FUERTE' : 'MUY_FUERTE');

// ---------- Bandas de Bollinger ----------
// media = SMA20; bandas = media ± 2 desviaciones estándar (poblacionales); %B = posición del precio en la banda.
export const bollinger = (cierres, n = 20, k = 2) => {
    if (cierres.length < n) return null;
    const ventana = cierres.slice(-n);
    const media = ventana.reduce((a, b) => a + b, 0) / n;
    const desv = Math.sqrt(ventana.reduce((a, x) => a + (x - media) ** 2, 0) / n);
    const superior = media + k * desv;
    const inferior = media - k * desv;
    const precio = ultimo(cierres);
    return {
        superior,
        media,
        inferior,
        ancho_relativo: media > 0 ? (superior - inferior) / media : null,
        porcentaje_b: superior > inferior ? (precio - inferior) / (superior - inferior) : 0.5,
    };
};

// ---------- Resumen técnico explicable ----------
// Puntaje de −1 (bajista) a +1 (alcista) con pesos explícitos, para que se vea qué aportó cada indicador:
//   tendencia 40% (precio contra EMA20 y pendiente de la EMA20), MACD 35% (histograma), RSI 25% (momentum).
// El ADX no suma al puntaje: dice si la tendencia tiene fuerza. Si falta algún indicador se marca "degradado".
export const PESOS_TECNICO = { tendencia: 0.40, macd: 0.35, rsi: 0.25 };

export const analizarTecnico = (barras = []) => {
    const validas = (barras ?? []).filter((b) => finito(b?.c) && finito(b?.h) && finito(b?.l));
    const cierres = validas.map((b) => b.c);
    const precio = ultimo(cierres);
    const fechaUltimaBarra = ultimo(validas)?.t ?? null;

    const ema20Serie = serieEMA(cierres, 20);
    const ema20 = ultimo(ema20Serie);
    const ema20Hace5 = ema20Serie.length > 5 ? ema20Serie[ema20Serie.length - 6] : null;
    const valorRSI = rsi(cierres, 14);
    const valorMACD = macd(cierres, 12, 26, 9);
    const valorADX = adx(validas, 14);
    const valorBB = bollinger(cierres, 20, 2);

    const faltantes = [];
    if (ema20 == null) faltantes.push('EMA20');
    if (valorRSI == null) faltantes.push('RSI');
    if (valorMACD == null) faltantes.push('MACD');
    if (valorADX == null) faltantes.push('ADX');
    if (valorBB == null) faltantes.push('BOLLINGER');

    // Cada componente se normaliza a [−1, 1]
    const componentes = {};
    if (ema20 != null && ema20Hace5 != null && precio > 0) {
        const distancia = (precio - ema20) / ema20;          // ±5% arriba/abajo de la EMA = ±1
        const pendiente = (ema20 - ema20Hace5) / ema20Hace5;  // ±2% en 5 días = ±1
        componentes.tendencia = limitar(0.5 * limitar(distancia / 0.05) + 0.5 * limitar(pendiente / 0.02));
    }
    if (valorMACD && precio > 0) componentes.macd = limitar((valorMACD.histograma / precio) / 0.005); // ±0.5% del precio = ±1
    if (valorRSI != null) componentes.rsi = limitar((valorRSI - 50) / 20); // RSI 70 = +1, RSI 30 = −1

    const pesoUsado = Object.keys(componentes).reduce((a, c) => a + PESOS_TECNICO[c], 0);
    const puntaje = pesoUsado > 0
        ? Object.entries(componentes).reduce((a, [c, v]) => a + PESOS_TECNICO[c] * v, 0) / pesoUsado
        : null;
    const sesgo = puntaje == null ? 'SIN_DATOS' : puntaje > 0.2 ? 'ALCISTA' : puntaje < -0.2 ? 'BAJISTA' : 'NEUTRAL';

    const evidencia = [];
    if (ema20 != null) evidencia.push(`Cierre de la última barra diaria ${r2(precio)} ${precio >= ema20 ? 'arriba' : 'abajo'} de la EMA20 (${r2(ema20)}).`);
    if (valorRSI != null) evidencia.push(`RSI14 ${r2(valorRSI)} (${zonaRSI(valorRSI)}).`);
    if (valorMACD) {
        evidencia.push(`Histograma MACD ${valorMACD.histograma >= 0 ? 'positivo' : 'negativo'} (${r4(valorMACD.histograma)})`
            + (valorMACD.cruce !== 'NINGUNO' ? `, cruce ${valorMACD.cruce.toLowerCase()} reciente.` : '.'));
    }
    if (valorADX) {
        evidencia.push(`ADX14 ${r2(valorADX.adx)} (${fuerzaADX(valorADX.adx)}); +DI ${r2(valorADX.di_mas)} vs −DI ${r2(valorADX.di_menos)}.`);
    }
    if (valorBB) evidencia.push(`%B de Bollinger ${r2(valorBB.porcentaje_b)} (0 = banda inferior, 1 = banda superior).`);

    return {
        precio: r2(precio), // compatibilidad: es el CIERRE de la última barra, nunca el spot actual
        fecha_ultima_barra: fechaUltimaBarra,
        barras_usadas: validas.length,
        indicadores: {
            ema20: r2(ema20),
            rsi14: valorRSI == null ? null : { valor: r2(valorRSI), zona: zonaRSI(valorRSI) },
            macd: valorMACD && {
                linea: r4(valorMACD.linea), senal: r4(valorMACD.senal), histograma: r4(valorMACD.histograma), cruce: valorMACD.cruce,
            },
            adx14: valorADX && {
                adx: r2(valorADX.adx), di_mas: r2(valorADX.di_mas), di_menos: r2(valorADX.di_menos), fuerza: fuerzaADX(valorADX.adx),
            },
            bollinger: valorBB && {
                superior: r2(valorBB.superior), media: r2(valorBB.media), inferior: r2(valorBB.inferior),
                ancho_relativo: r4(valorBB.ancho_relativo), porcentaje_b: r2(valorBB.porcentaje_b),
            },
        },
        puntaje: r2(puntaje),
        sesgo,
        fuerza_tendencia: valorADX ? fuerzaADX(valorADX.adx) : null,
        aportes: Object.fromEntries(Object.entries(componentes).map(([c, v]) => [c, { valor: r2(v), peso: PESOS_TECNICO[c] }])),
        degradado: faltantes.length > 0,
        faltantes,
        evidencia,
    };
};

// Efecto del análisis técnico en una estrategia (mismo formato que el de noticias):
//   { accion: 'DESCARTAR' | 'BAJAR' | 'SUBIR' | 'NINGUNA', factor, motivo }
// Solo actúa con tendencia FUERTE (ADX ≥ 25): sin fuerza, la dirección no es confiable.
export const efectoTecnicoEnEstrategia = (tecnico, estrategia) => {
    if (!tecnico || tecnico.sesgo === 'SIN_DATOS') return { accion: 'NINGUNA', factor: 1, motivo: 'Sin datos técnicos suficientes.' };
    const fuerte = ['FUERTE', 'MUY_FUERTE'].includes(tecnico.fuerza_tendencia);
    const detalle = `sesgo ${tecnico.sesgo}, puntaje ${tecnico.puntaje}, ADX ${tecnico.indicadores?.adx14?.adx ?? '—'}`;

    if (fuerte && tecnico.sesgo === 'BAJISTA') {
        if (estrategia === 'wheel') {
            return { accion: 'DESCARTAR', factor: 0, motivo: `Tendencia bajista fuerte (${detalle}): el put probablemente se asigne con pérdida.` };
        }
        if (estrategia === 'pmcc') return { accion: 'BAJAR', factor: 0.7, motivo: `Tendencia bajista fuerte (${detalle}): la LEAPS pierde valor.` };
    }
    if (fuerte && tecnico.sesgo === 'ALCISTA' && ['wheel', 'pmcc'].includes(estrategia)) {
        return { accion: 'SUBIR', factor: 1.1, motivo: `Tendencia alcista fuerte (${detalle}): favorece a la estrategia.` };
    }
    return { accion: 'NINGUNA', factor: 1, motivo: `Sin efecto (${detalle}).` };
};