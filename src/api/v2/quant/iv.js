// Volatilidad implícita (Said): Newton-Raphson y comparación contra Binomial
import { d1d2, pdfNormal, precioBS, precioBinomial } from './valuar.js';

// Vega "cruda" (por 1.00 de volatilidad), se usa dentro de Newton-Raphson
export const vegaCruda = (S, K, T, r, sigma, q = 0) => {
    const { d1 } = d1d2(S, K, T, r, sigma, q);
    return S * Math.exp(-q * T) * pdfNormal(d1) * Math.sqrt(T);
};

// ---------- Newton-Raphson (con respaldo de bisección) ----------
export const ivNewtonRaphson = (tipo, precioMercado, S, K, T, r, q = 0, tol = 1e-8, maxIter = 100) => {
    let lo = 1e-6;
    let hi = 5;
    // Punto de partida (aprox. Brenner-Subrahmanyam), acotado
    let sigma = Math.min(Math.max(Math.sqrt((2 * Math.PI) / T) * (precioMercado / S), 0.05), 3);
    const historial = [];

    for (let i = 1; i <= maxIter; i++) {
        const f = precioBS(tipo, S, K, T, r, sigma, q) - precioMercado;
        historial.push({ iteracion: i, sigma, error: f });
        if (Math.abs(f) < tol) {
            return { iv: sigma, iteraciones: i, convergio: true, historial };
        }
        // Actualizar el intervalo [lo, hi] que contiene la raíz
        if (f > 0) hi = sigma; else lo = sigma;

        const vega = vegaCruda(S, K, T, r, sigma, q);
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
export const limitesPrecio = (tipo, S, K, T, r, q = 0) => {
    const minimo = tipo === 'CALL'
        ? Math.max(S * Math.exp(-q * T) - K * Math.exp(-r * T), 0)
        : Math.max(K * Math.exp(-r * T) - S * Math.exp(-q * T), 0);
    const maximo = tipo === 'CALL' ? S * Math.exp(-q * T) : K * Math.exp(-r * T);
    return { minimo, maximo };
};
