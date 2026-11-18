// =====================================================================================================
// ARCHIVO: quant/tecnico.js  →  CORE TÉCNICO (TENDENCIA)
// QUÉ: dice hacia dónde va el precio y con qué fuerza: EMA20, ADX14 y Bandas de Bollinger(20, 2).
// POR QUÉ: si la acción viene cayendo fuerte, no conviene vender un put (Wheel) porque te lo asignan con
//          pérdida; si viene subiendo fuerte, favorece al Wheel y al PMCC.
// ORIGEN: [Wilder] ADX (libro de 1978, 14 periodos y las líneas 20/25/50); [Bollinger] John Bollinger
//         (años 80, 20 días y 2 desviaciones); [Guía] §4.1.4 pide esos parámetros; [Equipo] escalas propias.
// =====================================================================================================
// Core TÉCNICO (matemática pura: sin Express, sin base de datos, sin broker y sin importar otro core).
// Mide la TENDENCIA: dónde está el precio contra su EMA20, qué tan fuerte es la tendencia (ADX) y qué tan estirado está
// (Bollinger). Parámetros fijos de la guía §4.1.4: EMA 20, ADX 14, Bollinger 20/2.
// Entrada: barras diarias [{ o, h, l, c, v }] de la más vieja a la más nueva.
import { barrasValidas, limitar, r2, r4, serieEMA, ultimo } from './matematica.js';

// Parámetros fijos (se muestran en la pantalla): EMA de 20 días [Guía], ADX de 14 [Wilder],
// Bollinger de 20 días con 2 desviaciones estándar [Bollinger]. Object.freeze = nadie los cambia.
export const PARAMETROS_TECNICO = Object.freeze({ ema: 20, adx: 14, bollinger: Object.freeze({ periodo: 20, desviaciones: 2 }) });

// ---------- ADX, +DI, −DI (Wilder) ----------
// ADX mide la FUERZA de la tendencia (no la dirección); +DI y −DI dicen la dirección.
// ADX (Índice Direccional Promedio) [Wilder]
//   QUÉ: de 0 a 100, qué tan FUERTE es la tendencia (no dice si sube o baja; eso lo dicen +DI y −DI).
//   CÓMO, paso a paso:
//     1) Cada día: subida = máximo de hoy − máximo de ayer; bajada = mínimo de ayer − mínimo de hoy.
//        +DM = la subida si fue mayor que la bajada (si no, 0); −DM = la bajada si fue mayor (si no, 0).
//        TR = rango verdadero (igual que en el ATR).
//     2) Se suavizan los tres con Wilder: S = S − S/14 + dato de hoy.
//     3) +DI = 100 × +DM suavizado / TR suavizado ;  −DI = 100 × −DM suavizado / TR suavizado.
//     4) DX = 100 × |+DI − −DI| / (+DI + −DI)  → qué tanto domina un lado sobre el otro.
//     5) ADX = promedio de Wilder del DX (14 días).
//   EJEMPLO del paso 4: +DI 30 y −DI 10 → DX = 100 × 20 / 40 = 50 (un lado domina mucho).
//   Se necesitan 2 × 14 + 1 = 29 velas: 14 para el primer DX suavizado y 14 más para promediar el ADX.
//   VARIABLES: tr, dmMas, dmMenos = listas por día; trS, masS, menosS = sus versiones suavizadas;
//     diMas, diMenos = +DI y −DI; dx = lista de DX; valor = ADX final.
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
// fuerzaADX: traduce el ADX a palabras [Wilder, Guía]: < 20 sin tendencia, 20–25 débil, 25–50 fuerte, ≥ 50 muy fuerte.
export const fuerzaADX = (valor) => (valor < 20 ? 'SIN_TENDENCIA' : valor < 25 ? 'DEBIL' : valor < 50 ? 'FUERTE' : 'MUY_FUERTE');

// ---------- Bandas de Bollinger ----------
// media = SMA20; bandas = media ± 2 desviaciones estándar (poblacionales); %B = posición del precio en la banda.
// Bandas de Bollinger [Bollinger]
//   QUÉ: un canal alrededor del precio. media = promedio simple de 20 días; bandas = media ± 2 desviaciones.
//   POR QUÉ 2 desviaciones: en una distribución normal ~95% de los datos caen dentro de ±2 desviaciones.
//   Usa la desviación POBLACIONAL (divide entre n, no n − 1), como la define John Bollinger.
//   %B = (precio − banda inferior) / (banda superior − banda inferior): 0 = toca abajo, 1 = toca arriba, 0.5 = en medio.
//   EJEMPLO: media 100, desviación 3 → bandas 94 y 106; precio 103 → %B = 9 / 12 = 0.75.
//   ancho_relativo = (superior − inferior) / media: qué tan ancho está el canal (en el ejemplo 12 / 100 = 0.12, o sea 12%).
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
// analizarTendencia(barras): junta EMA20, ADX y Bollinger y calcula el COMPONENTE DE TENDENCIA (−1..+1).
//   FÓRMULA [Equipo]: componente = 0.5 × distancia + 0.5 × pendiente, cada una recortada a ±1, donde
//     distancia = (precio − EMA20) / EMA20, dividida entre 0.05 → estar 5% arriba de la EMA20 vale +1.
//     pendiente = (EMA20 de hoy − EMA20 de hace 5 días) / EMA20 de hace 5 días, dividida entre 0.02
//                 → que la EMA20 suba 2% en 5 días (una semana de bolsa) vale +1.
//   Los 5% y 2% los escogimos nosotros como "movimiento claro" para una acción grande [Equipo].
//   EJEMPLO: precio 105, EMA20 100, EMA20 de hace 5 días 99
//     → distancia = 0.05 / 0.05 = 1 ; pendiente = 0.0101 / 0.02 = 0.505 → componente = 0.5 + 0.2525 = 0.75.
//   VARIABLES: validas = velas completas; cierres = cierres; emaSerie = EMA20 de cada día;
//     ema20Hace5 = la EMA de 5 velas antes (posición length − 6); valorADX, valorBB = resultados;
//     faltantes / degradado = qué no se pudo calcular; evidencia = frases para el usuario.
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

    // Si falta algo NO se inventa: se anota en faltantes y la respuesta sale marcada "degradado".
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

    // Lo que regresa: parámetros, último cierre y su fecha, cuántas velas, EMA20, ADX (+DI, −DI y fuerza),
    // Bollinger (bandas, ancho y %B), el componente de tendencia (−1..+1) y la evidencia en texto.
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
