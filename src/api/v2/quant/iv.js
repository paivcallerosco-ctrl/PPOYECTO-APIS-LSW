// =====================================================================================================
// ARCHIVO: quant/iv.js  →  VOLATILIDAD IMPLÍCITA (IV)
// QUÉ: encuentra la volatilidad que, metida en la fórmula de Black-Scholes, da EXACTAMENTE el precio que
//      tiene la opción en el mercado. A ese número se le llama volatilidad implícita (IV).
// POR QUÉ: el broker da el precio de la opción, pero no siempre la IV. Con la IV sabemos si las opciones
//          están caras (IV alta) o baratas (IV baja). Al revés no se puede despejar con álgebra, por eso
//          se "adivina y corrige" con métodos numéricos.
// ORIGEN: Black-Scholes (Black y Scholes, 1973); método de Newton-Raphson (cálculo numérico clásico);
//         punto de arranque de Brenner y Subrahmanyam (1988). Lo programó Said (por eso dice "(Said)").
// VARIABLES QUE SE REPITEN EN TODO EL ARCHIVO:
//   tipo = 'CALL' o 'PUT'; precioMercado = lo que cuesta la opción hoy; S = precio de la acción;
//   K = strike; T = tiempo al vencimiento EN AÑOS (30 días = 30/365 ≈ 0.082); r = tasa libre de riesgo
//   (ej. 0.045 = 4.5%); q = dividendos como tasa anual; sigma = volatilidad que se está probando.
// =====================================================================================================
// Volatilidad implícita (Said): Newton-Raphson y comparación contra Binomial
import { d1d2, pdfNormal, precioBS, precioBinomial } from './valuar.js';

// Vega "cruda" (por 1.00 de volatilidad), se usa dentro de Newton-Raphson
// vegaCruda: cuánto cambia el precio de la opción si la volatilidad sube 1.00 (100 puntos).
//   FÓRMULA: Vega = S × e^(−qT) × N'(d1) × √T, donde N'(d1) = campana normal (pdfNormal) en d1.
//   POR QUÉ "cruda": los brokers la muestran por 1 punto (÷100); aquí se usa sin dividir porque es la
//   derivada que necesita Newton-Raphson.
export const vegaCruda = (S, K, T, r, sigma, q = 0) => {
    const { d1 } = d1d2(S, K, T, r, sigma, q);
    return S * Math.exp(-q * T) * pdfNormal(d1) * Math.sqrt(T);
};

// ---------- Newton-Raphson (con respaldo de bisección) ----------
// ivNewtonRaphson: busca la IV con Newton-Raphson y, si se sale del rango, con bisección.
//   IDEA DE NEWTON: si con sigma el precio sale $0.50 más caro y la vega es 10, hay que bajar sigma
//     0.50 / 10 = 0.05.  Nuevo sigma = sigma − error / vega. Se repite hasta que el error sea casi 0.
//   VARIABLES: lo y hi = límites donde seguro está la respuesta (0.000001 a 5 = 0% a 500% de IV);
//     tol = 1e-8 = error aceptado (0.00000001 dólares); maxIter = 100 intentos máximo;
//     historial = cada intento con su sigma y su error (para mostrar cómo se llegó).
export const ivNewtonRaphson = (tipo, precioMercado, S, K, T, r, q = 0, tol = 1e-8, maxIter = 100) => {
    let lo = 1e-6;
    let hi = 5;
    // Punto de partida (aprox. Brenner-Subrahmanyam), acotado
    // Primer intento [Brenner-Subrahmanyam 1988]: sigma ≈ √(2π / T) × (precio de la opción / S).
    //   Se recorta entre 0.05 (5%) y 3 (300%) para no empezar con algo absurdo.
    //   EJEMPLO: opción de $5, acción de $100, T = 0.25 → √(6.283/0.25) × 0.05 = 5.01 × 0.05 ≈ 0.25 (25%).
    let sigma = Math.min(Math.max(Math.sqrt((2 * Math.PI) / T) * (precioMercado / S), 0.05), 3);
    const historial = [];

    for (let i = 1; i <= maxIter; i++) {
        // f = error: precio con este sigma − precio real. Si f > 0 el sigma está muy alto; si f < 0, muy bajo.
        const f = precioBS(tipo, S, K, T, r, sigma, q) - precioMercado;
        historial.push({ iteracion: i, sigma, error: f });
        if (Math.abs(f) < tol) {
            return { iv: sigma, iteraciones: i, convergio: true, historial };
        }
        // Actualizar el intervalo [lo, hi] que contiene la raíz
        if (f > 0) hi = sigma; else lo = sigma;

        const vega = vegaCruda(S, K, T, r, sigma, q);
        // Paso de Newton. Si la vega es casi 0 (1e-10) no se puede dividir: se marca NaN y se usa bisección.
        let siguiente = vega > 1e-10 ? sigma - f / vega : NaN;
        // Si Newton se sale del intervalo, usar bisección
        if (!Number.isFinite(siguiente) || siguiente <= lo || siguiente >= hi) {
            siguiente = (lo + hi) / 2;
        }
        sigma = siguiente;
    }
    return { iv: sigma, iteraciones: maxIter, convergio: false, historial };
};

// ---------- IV usando el modelo Binomial (bisección) ----------
// ivBinomial: la misma búsqueda pero con el modelo Binomial (árbol de precios) y solo bisección.
//   POR QUÉ: el Binomial sirve para opciones AMERICANAS (se pueden ejercer antes); Black-Scholes no.
//   BISECCIÓN: prueba la mitad del rango (mid); si el precio sale caro, la respuesta está abajo
//     (hi = mid); si sale barato, está arriba (lo = mid). Cada vuelta parte el rango a la mitad.
//   VARIABLES: pasos = 200 escalones del árbol [Equipo, suficiente precisión]; americana = true/false;
//     tol = 1e-6 = 0.000001 dólares de error aceptado; 100 vueltas como máximo.
export const ivBinomial = (tipo, precioMercado, S, K, T, r, q = 0, pasos = 200, americana = false, tol = 1e-6) => {
    let lo = 1e-4;
    let hi = 5;
    for (let i = 0; i < 100; i++) {
        const mid = (lo + hi) / 2;
        let f;
        try {
            f = precioBinomial(tipo, S, K, T, r, mid, q, pasos, americana) - precioMercado;
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            // sigma demasiado baja para el árbol: buscar en volatilidades más altas
            lo = mid;
            continue;
        }
        if (Math.abs(f) < tol) return mid;
        if (f > 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
};

// Límites sin arbitraje para el precio de una opción europea
// limitesPrecio: el precio mínimo y máximo que puede tener una opción sin que haya "dinero gratis" (arbitraje).
//   CALL: mínimo = máx(S·e^(−qT) − K·e^(−rT), 0); máximo = S·e^(−qT) (nunca vale más que la acción).
//   PUT:  mínimo = máx(K·e^(−rT) − S·e^(−qT), 0); máximo = K·e^(−rT) (nunca vale más que el strike).
//   e^(−rT) = traer un dinero del futuro a hoy con la tasa r. Si el precio del mercado se sale de estos
//   límites, ninguna IV lo puede explicar y no se debe calcular.
//   ORIGEN: cotas de Merton (1973), estándar de cualquier libro de opciones (Hull, "Options, Futures...").
export const limitesPrecio = (tipo, S, K, T, r, q = 0) => {
    const minimo = tipo === 'CALL'
        ? Math.max(S * Math.exp(-q * T) - K * Math.exp(-r * T), 0)
        : Math.max(K * Math.exp(-r * T) - S * Math.exp(-q * T), 0);
    const maximo = tipo === 'CALL' ? S * Math.exp(-q * T) : K * Math.exp(-r * T);
    return { minimo, maximo };
};
