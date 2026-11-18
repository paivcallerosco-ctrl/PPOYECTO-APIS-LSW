// =====================================================================================================
// ARCHIVO: src/api/v2/quant/indicadores.js  →  CORE DE INDICADORES
// -----------------------------------------------------------------------------------------------------
// QUÉ HACE: con las velas diarias de una acción calcula 3 indicadores: RSI, MACD y ATR.
// POR QUÉ: el recomendador necesita saber si la acción trae "impulso" (va con fuerza para arriba o
//          para abajo) y cuánto se mueve en un día. Eso ayuda a decidir qué estrategia de opciones conviene.
// QUÉ NO HACE: no usa Express, ni base de datos, ni el broker, ni otro core. Solo matemáticas.
//              Así se puede probar solo (tests/indicadores.unit.test.js) y no depende de nadie.
//
// ENTRADA: "barras" = lista de velas diarias, de la más vieja a la más nueva. Cada vela trae:
//   o = apertura (open), h = máximo (high), l = mínimo (low), c = cierre (close), v = volumen.
//   Ejemplo de una vela: { o: 100, h: 105, l: 99, c: 104, v: 1200000 }
//
// OJO: los indicadores solo usan precios que YA pasaron. Describen cómo se ha movido el precio,
//      no adivinan el precio de mañana.
//
// DE DÓNDE SALEN LAS FÓRMULAS (cada número dice su origen):
//   [Wilder]  J. Welles Wilder Jr., libro "New Concepts in Technical Trading Systems" (1978).
//             Ahí nacen el RSI y el ATR, con 14 periodos y las líneas de 70 y 30.
//   [Appel]   Gerald Appel, creador del MACD (finales de los 70), con los números 12, 26 y 9.
//   [Guía]    La guía de la materia, sección 4.1.4, que pide usar esos mismos parámetros.
//   [Equipo]  Números que escogimos nosotros para pasar cada indicador a una escala de −1 a +1.
//             NO son de ningún libro: son una decisión de diseño y así se le debe explicar al profe.
// =====================================================================================================

// Funciones de apoyo que viven en ./matematica.js (las comparten varios cores):
//   barrasValidas → quita velas que vengan incompletas (sin c, h o l).
//   finito        → dice si un valor es un número de verdad (no null, no NaN, no infinito).
//   limitar       → recorta un número para que quede entre −1 y +1 (ej. limitar(1.7) = 1).
//   r2 / r4       → redondean a 2 o 4 decimales para mostrar.
//   serieEMA      → calcula la media móvil exponencial de toda la serie (la usa el MACD).
//   ultimo        → regresa el último elemento de una lista (el dato más reciente).
import { barrasValidas, finito, limitar, r2, r4, serieEMA, ultimo } from './matematica.js';

// -----------------------------------------------------------------------------------------------------
// PARÁMETROS FIJOS
// QUÉ: los "números mágicos" de cada indicador, en un solo lugar.
// POR QUÉ: el profe pidió que sean fijos y que se vean. La interfaz los muestra tal cual, por ejemplo
//          "MACD(12,26,9)". Object.freeze los congela: nadie los puede cambiar mientras corre el programa.
//   rsi: 14          → 14 días [Wilder]. Es el estándar de la industria.
//   macd.rapida: 12  → media exponencial de 12 días (más o menos 2 semanas y media de bolsa) [Appel].
//   macd.lenta: 26   → media exponencial de 26 días (más o menos 1 mes de bolsa) [Appel].
//   macd.senal: 9    → media exponencial de 9 días de la línea MACD [Appel].
//   atr: 14          → 14 días [Wilder].
// -----------------------------------------------------------------------------------------------------
export const PARAMETROS_INDICADORES = Object.freeze({
    rsi: 14,
    macd: Object.freeze({ rapida: 12, lenta: 26, senal: 9 }),
    atr: 14,
});

// =====================================================================================================
// RSI (Índice de Fuerza Relativa) [Wilder]
// QUÉ: un número de 0 a 100 que compara cuánto SUBIÓ contra cuánto BAJÓ la acción en los últimos días.
// POR QUÉ: si casi todos los días fueron de subida, la acción puede estar "cara" por ahora (sobrecompra);
//          si casi todos fueron de bajada, puede estar "barata" por ahora (sobreventa).
// FÓRMULA:
//   RS  = ganancia promedio / pérdida promedio
//   RSI = 100 − 100 / (1 + RS)
// EJEMPLO: ganancia promedio 1.2 dólares y pérdida promedio 0.8 dólares
//          → RS = 1.2 / 0.8 = 1.5  → RSI = 100 − 100 / 2.5 = 100 − 40 = 60.
// VARIABLES:
//   cierres  = lista de precios de cierre (de la más vieja a la más nueva).
//   n        = cuántos días mira (14).
//   ganancia = promedio de lo que subió en los días de subida.
//   perdida  = promedio de lo que bajó en los días de bajada (se guarda en positivo).
//   d        = cambio de un día al otro: cierre de hoy − cierre de ayer.
// =====================================================================================================
export const rsi = (cierres, n = 14) => {
    // Para 14 cambios se necesitan 15 cierres (el primer cambio necesita un "ayer"). Si no hay, no se inventa.
    if (cierres.length < n + 1) return null;
    let ganancia = 0;
    let perdida = 0;
    // PASO 1: suma de subidas y suma de bajadas de los primeros 14 cambios.
    for (let i = 1; i <= n; i++) {
        const d = cierres[i] - cierres[i - 1];
        if (d > 0) ganancia += d; else perdida -= d; // "perdida -= d" con d negativo la deja positiva
    }
    // PASO 2: se divide entre 14 para tener el promedio simple de arranque.
    ganancia /= n;
    perdida /= n;
    // PASO 3: suavizado de Wilder para el resto de los días:
    //   nuevo promedio = (promedio anterior × 13 + dato de hoy) / 14
    // El 13 sale de n − 1. Así el día nuevo pesa 1/14 y la historia pesa 13/14:
    // el RSI se mueve poco a poco y no brinca con un solo día raro.
    for (let i = n + 1; i < cierres.length; i++) {
        const d = cierres[i] - cierres[i - 1];
        ganancia = (ganancia * (n - 1) + Math.max(d, 0)) / n; // si hoy bajó, la subida de hoy cuenta 0
        perdida = (perdida * (n - 1) + Math.max(-d, 0)) / n;  // si hoy subió, la bajada de hoy cuenta 0
    }
    // Casos especiales para no dividir entre cero:
    if (ganancia === 0 && perdida === 0) return 50; // el precio no se movió nada: neutral, justo a la mitad
    if (perdida === 0) return 100;                  // solo subió: el RSI máximo posible
    return 100 - 100 / (1 + ganancia / perdida);
};

// Traduce el número del RSI a palabras.
// 70 y 30 son las líneas que propuso Wilder [Wilder]: arriba de 70 = sobrecompra, abajo de 30 = sobreventa.
export const zonaRSI = (valor) => (valor >= 70 ? 'SOBRECOMPRA' : valor <= 30 ? 'SOBREVENTA' : 'NEUTRAL');

// =====================================================================================================
// MACD (Convergencia/Divergencia de Medias Móviles) [Appel]
// QUÉ: compara una media rápida (12 días) contra una lenta (26 días) para ver si el impulso crece o se apaga.
// POR QUÉ: cuando la media rápida se separa hacia arriba de la lenta, el precio está acelerando para arriba.
// FÓRMULAS:
//   línea      = EMA12 − EMA26
//   señal      = EMA9 de la línea
//   histograma = línea − señal   (positivo = impulso alcista, negativo = impulso bajista)
//   EMA = media móvil exponencial: le da más peso a los días recientes.
//         Su factor es k = 2 / (n + 1); para 12 días k = 2/13 ≈ 0.154 (el día de hoy pesa 15.4%).
// EJEMPLO: EMA12 = 102, EMA26 = 100 → línea = 2. Si la señal = 1.5 → histograma = 0.5 (positivo, alcista).
// VARIABLES:
//   rapida, lenta, senal = 12, 26 y 9 días.
//   emaR / emaL          = serie de la EMA rápida y de la lenta (un valor por día).
//   linea                = serie de la línea MACD.
//   validas              = solo los días donde ya existe la línea (los primeros 25 no tienen EMA26).
//   serieSenal           = EMA9 de la línea.
//   hist                 = serie del histograma.
//   actual / previo      = histograma de hoy y de ayer.
//   cruce                = si hoy el histograma cambió de signo.
// =====================================================================================================
export const macd = (cierres, rapida = 12, lenta = 26, senal = 9) => {
    // Hacen falta 26 días para la primera EMA26 y 9 más para la primera señal: mínimo 35 cierres.
    if (cierres.length < lenta + senal) return null;
    const emaR = serieEMA(cierres, rapida);
    const emaL = serieEMA(cierres, lenta);
    // Línea MACD día por día. Si a ese día todavía le falta alguna de las dos EMAs, se deja vacío (null).
    const linea = cierres.map((_, i) => (emaR[i] != null && emaL[i] != null ? emaR[i] - emaL[i] : null));
    const validas = linea.filter((x) => x != null);
    const serieSenal = serieEMA(validas, senal);
    // Histograma = línea − señal, solo en los días donde ya hay señal.
    const hist = validas.map((x, i) => (serieSenal[i] != null ? x - serieSenal[i] : null)).filter((x) => x != null);
    if (hist.length < 2) return null; // para ver un cruce se necesitan al menos hoy y ayer

    const actual = ultimo(hist);
    const previo = hist[hist.length - 2];
    // CRUCE: ayer el histograma era ≤ 0 y hoy es > 0 → cruce ALCISTA (la línea pasó arriba de la señal).
    //        ayer era ≥ 0 y hoy es < 0 → cruce BAJISTA. Si no cambió de signo → NINGUNO.
    const cruce = previo <= 0 && actual > 0 ? 'ALCISTA' : previo >= 0 && actual < 0 ? 'BAJISTA' : 'NINGUNO';

    return { linea: ultimo(validas), senal: ultimo(serieSenal), histograma: actual, cruce };
};

// =====================================================================================================
// ATR (Rango Verdadero Promedio) [Wilder]
// QUÉ: cuántos dólares se mueve la acción en un día normal. NO dice si sube o baja, solo qué tanto se mueve.
// POR QUÉ: a una estrategia que vende opciones (Wheel) le conviene una acción tranquila (ATR bajo);
//          a Gamma Scalping le conviene una que se mueva mucho (ATR alto).
// FÓRMULA:
//   TR (rango verdadero de un día) = el mayor de estos 3:
//     1) máximo − mínimo del día
//     2) |máximo − cierre de ayer|   (por si abrió con brinco hacia arriba)
//     3) |mínimo − cierre de ayer|   (por si abrió con brinco hacia abajo)
//   ATR = promedio de los TR con el mismo suavizado de Wilder que el RSI.
// EJEMPLO: máximo 105, mínimo 100, cierre de ayer 98
//          → TR = mayor(105 − 100, |105 − 98|, |100 − 98|) = mayor(5, 7, 2) = 7 dólares.
// VARIABLES:
//   barras = velas; n = 14 días; tr = lista de rangos verdaderos;
//   h, l   = máximo y mínimo del día; cPrev = cierre del día anterior; valor = ATR que se va calculando.
// =====================================================================================================
export const atr = (barras, n = 14) => {
    // Igual que el RSI: 14 rangos necesitan 15 velas, porque cada TR usa el cierre de ayer.
    if (barras.length < n + 1) return null;
    const tr = [];
    for (let i = 1; i < barras.length; i++) {
        const { h, l } = barras[i];
        const cPrev = barras[i - 1].c;
        tr.push(Math.max(h - l, Math.abs(h - cPrev), Math.abs(l - cPrev)));
    }
    // Arranque: promedio simple de los primeros 14 TR.
    let valor = tr.slice(0, n).reduce((a, b) => a + b, 0) / n;
    // Resto: suavizado de Wilder, nuevo = (anterior × 13 + TR de hoy) / 14.
    for (let i = n; i < tr.length; i++) valor = (valor * (n - 1) + tr[i]) / n;
    return valor;
};

// =====================================================================================================
// RESUMEN DEL CORE: analizarIndicadores(barras)
// QUÉ: junta los 3 indicadores en un solo objeto, dice si faltó alguno y escribe la "evidencia" en texto.
// POR QUÉ: el recomendador y la PWA leen este resumen, no las funciones sueltas.
// PASAR A ESCALA −1 a +1 [Equipo]: para que RSI y MACD se puedan comparar y sumar con pesos,
//   cada uno se convierte a un número entre −1 (bajista) y +1 (alcista):
//   - RSI:  (RSI − 50) / 20
//       El 50 es la mitad (ni sube ni baja). El 20 es la distancia de 50 a 70 (o de 50 a 30),
//       así RSI 70 = +1 y RSI 30 = −1.  Ejemplo: RSI 60 → (60 − 50) / 20 = +0.5.
//   - MACD: (histograma / precio) / 0.005
//       Se divide entre el precio para que una acción de 500 dólares y una de 20 se midan igual (en %).
//       El 0.005 (= 0.5% del precio) lo escogimos como "impulso fuerte": un histograma de 0.5% del precio
//       vale +1.  Ejemplo: precio 200, histograma 0.5 → 0.5 / 200 = 0.0025 → 0.0025 / 0.005 = +0.5.
//   - limitar(...) recorta a ±1 por si el valor se pasa (ej. RSI 90 daría +2, se deja en +1).
//   - El ATR NO entra en esta escala, porque no tiene dirección: solo se reporta.
// VARIABLES:
//   validas      = velas completas; cierres = solo los cierres; precio = último cierre.
//   nRsi, p, nAtr = parámetros fijos (14; {12, 26, 9}; 14).
//   valorRSI / valorMACD / valorATR = resultado de cada indicador (null si no hubo datos suficientes).
//   faltantes    = lista de los que no se pudieron calcular. Si hay alguno → degradado = true.
//   componentes  = RSI y MACD ya pasados a −1..+1.
//   evidencia    = frases en español que explican cada valor (se muestran al usuario).
// =====================================================================================================
export const analizarIndicadores = (barras = []) => {
    const validas = barrasValidas(barras);
    const cierres = validas.map((b) => b.c);
    const precio = ultimo(cierres);
    const { rsi: nRsi, macd: p, atr: nAtr } = PARAMETROS_INDICADORES;

    const valorRSI = rsi(cierres, nRsi);
    const valorMACD = macd(cierres, p.rapida, p.lenta, p.senal);
    const valorATR = atr(validas, nAtr);

    // Si falta un indicador NO se inventa: se anota en "faltantes" y se marca "degradado".
    const faltantes = [];
    if (valorRSI == null) faltantes.push('RSI');
    if (valorMACD == null) faltantes.push('MACD');
    if (valorATR == null) faltantes.push('ATR');

    // Escala −1..+1 [Equipo] (ver explicación arriba).
    const componentes = {};
    if (valorMACD && precio > 0) componentes.macd = limitar((valorMACD.histograma / precio) / 0.005);
    if (valorRSI != null) componentes.rsi = limitar((valorRSI - 50) / 20);

    // Evidencia en texto, por ejemplo: "RSI14 61.2 (NEUTRAL)."
    const evidencia = [];
    if (valorRSI != null) evidencia.push(`RSI${nRsi} ${r2(valorRSI)} (${zonaRSI(valorRSI)}).`);
    if (valorMACD) {
        evidencia.push(`Histograma MACD ${valorMACD.histograma >= 0 ? 'positivo' : 'negativo'} (${r4(valorMACD.histograma)})`
            + (valorMACD.cruce !== 'NINGUNO' ? `, cruce ${valorMACD.cruce.toLowerCase()} reciente.` : '.'));
    }
    // El ATR también se da en % del precio: 5 dólares en una acción de 100 (5%) no es lo mismo que en una de 500 (1%).
    if (valorATR != null) evidencia.push(`ATR${nAtr} ${r2(valorATR)} dólares${precio > 0 ? ` (${r2((valorATR / precio) * 100)}% del precio)` : ''}.`);

    // Lo que regresa el core (lo que ve la API en el JSON):
    //   parametros        → los números fijos, para mostrarlos.
    //   precio            → último cierre usado (no es el precio en vivo).
    //   barras_usadas     → cuántas velas se usaron.
    //   rsi14             → { valor, zona }.
    //   macd              → { linea, senal, histograma, cruce } con 4 decimales.
    //   atr14             → { valor en dólares, porcentaje_precio (0.0270 = 2.7%) }.
    //   componentes       → RSI y MACD en escala −1..+1.
    //   degradado / faltantes / evidencia → explicados arriba.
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
