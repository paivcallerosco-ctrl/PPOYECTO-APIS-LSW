// Core TÉCNICO (matemática pura: sin Express, sin base de datos, sin broker y sin importar otro core).
// Mide la TENDENCIA: dónde está el precio contra su EMA20, qué tan fuerte es la tendencia (ADX) y qué tan estirado está
// (Bollinger). Parámetros fijos de la guía §4.1.4: EMA 20, ADX 14, Bollinger 20/2.
// Entrada: barras diarias [{ o, h, l, c, v }] de la más vieja a la más nueva.
import { barrasValidas, limitar, r2, r4, serieEMA, ultimo } from './matematica.js';

export const PARAMETROS_TECNICO = Object.freeze({ ema: 20, adx: 14, bollinger: Object.freeze({ periodo: 20, desviaciones: 2 }) });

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

// ---------- Resumen del core ----------
// Componente de tendencia en [−1, 1]: distancia del precio a la EMA20 (±5% = ±1) y pendiente de la EMA20 (±2% en 5 días = ±1).
export const analizarTendencia = (barras = []) => {
    const validas = barrasValidas(barras);
    const cierres = validas.map((b) => b.c);
    const precio = ultimo(cierres);
    const { ema: nEma, adx: nAdx, bollinger: bb } = PARAMETROS_TECNICO;

    const emaSerie = serieEMA(cierres, nEma);
    const ema20 = ultimo(emaSerie);
    const ema20Hace5 = emaSerie.length > 5 ? emaSerie[emaSerie.length - 6] : null;
    const valorADX = adx(validas, nAdx);
    const valorBB = bollinger(cierres, bb.periodo, bb.desviaciones);

    const faltantes = [];
    if (ema20 == null) faltantes.push('EMA20');
    if (valorADX == null) faltantes.push('ADX');
    if (valorBB == null) faltantes.push('BOLLINGER');

    let componente = null;
    if (ema20 != null && ema20Hace5 != null && precio > 0) {
        const distancia = (precio - ema20) / ema20;
        const pendiente = (ema20 - ema20Hace5) / ema20Hace5;
        componente = limitar(0.5 * limitar(distancia / 0.05) + 0.5 * limitar(pendiente / 0.02));
    }

    const evidencia = [];
    if (ema20 != null) evidencia.push(`Cierre de la última barra diaria ${r2(precio)} ${precio >= ema20 ? 'arriba' : 'abajo'} de la EMA20 (${r2(ema20)}).`);
    if (valorADX) evidencia.push(`ADX14 ${r2(valorADX.adx)} (${fuerzaADX(valorADX.adx)}); +DI ${r2(valorADX.di_mas)} vs −DI ${r2(valorADX.di_menos)}.`);
    if (valorBB) evidencia.push(`%B de Bollinger ${r2(valorBB.porcentaje_b)} (0 = banda inferior, 1 = banda superior).`);

    return {
        parametros: PARAMETROS_TECNICO,
        precio: r2(precio),
        fecha_ultima_barra: ultimo(validas)?.t ?? null,
        barras_usadas: validas.length,
        ema20: r2(ema20),
        adx14: valorADX && {
            adx: r2(valorADX.adx), di_mas: r2(valorADX.di_mas), di_menos: r2(valorADX.di_menos), fuerza: fuerzaADX(valorADX.adx),
        },
        bollinger: valorBB && {
            superior: r2(valorBB.superior), media: r2(valorBB.media), inferior: r2(valorBB.inferior),
            ancho_relativo: r4(valorBB.ancho_relativo), porcentaje_b: r2(valorBB.porcentaje_b),
        },
        fuerza_tendencia: valorADX ? fuerzaADX(valorADX.adx) : null,
        componente_tendencia: componente,
        degradado: faltantes.length > 0,
        faltantes,
        evidencia,
    };
};
