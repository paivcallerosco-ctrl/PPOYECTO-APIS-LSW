// Motor cuantitativo F0: Black-Scholes, Griegas y Binomial (CRR)

// ---------- Distribución normal ----------
export const pdfNormal = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

// Función de distribución acumulada normal (aprox. Numerical Recipes, error < 1.2e-7)
const cdfNormal = (x) => {
    const z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.5 * z);
    const erfc =
        t *
        Math.exp(
            -z * z - 1.26551223 +
            t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
            t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
            t * (-0.82215223 + t * 0.17087277))))))))
        );
    return x >= 0 ? 1 - 0.5 * erfc : 0.5 * erfc;
};

// ---------- Black-Scholes ----------
// S: precio del subyacente, K: strike, T: años, r: tasa libre de riesgo,
// sigma: volatilidad, q: dividendos (rendimiento continuo)
export const d1d2 = (S, K, T, r, sigma, q) => {
    const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * Math.sqrt(T));
    return { d1, d2: d1 - sigma * Math.sqrt(T) };
};

export const precioBS = (tipo, S, K, T, r, sigma, q = 0) => {
    const { d1, d2 } = d1d2(S, K, T, r, sigma, q);
    if (tipo === 'CALL') {
        return S * Math.exp(-q * T) * cdfNormal(d1) - K * Math.exp(-r * T) * cdfNormal(d2);
    }
    return K * Math.exp(-r * T) * cdfNormal(-d2) - S * Math.exp(-q * T) * cdfNormal(-d1);
};

// ---------- Griegas ----------
// Convención: theta por día, vega y rho por cada 1% de cambio
export const griegas = (tipo, S, K, T, r, sigma, q = 0) => {
    const { d1, d2 } = d1d2(S, K, T, r, sigma, q);
    const eqT = Math.exp(-q * T);
    const erT = Math.exp(-r * T);
    const esCall = tipo === 'CALL';

    const delta = esCall ? eqT * cdfNormal(d1) : eqT * (cdfNormal(d1) - 1);
    const gamma = (eqT * pdfNormal(d1)) / (S * sigma * Math.sqrt(T));
    const vega = (S * eqT * pdfNormal(d1) * Math.sqrt(T)) / 100;

    const termino1 = -(S * eqT * pdfNormal(d1) * sigma) / (2 * Math.sqrt(T));
    const thetaAnual = esCall
        ? termino1 - r * K * erT * cdfNormal(d2) + q * S * eqT * cdfNormal(d1)
        : termino1 + r * K * erT * cdfNormal(-d2) - q * S * eqT * cdfNormal(-d1);
    const theta = thetaAnual / 365;

    const rho = esCall
        ? (K * T * erT * cdfNormal(d2)) / 100
        : (-K * T * erT * cdfNormal(-d2)) / 100;

    return { delta, gamma, theta, vega, rho };
};

// ---------- Binomial (Cox-Ross-Rubinstein) ----------
export const precioBinomial = (tipo, S, K, T, r, sigma, q = 0, pasos = 200, americana = false) => {
    const dt = T / pasos;
    const u = Math.exp(sigma * Math.sqrt(dt));
    const d = 1 / u;
    const p = (Math.exp((r - q) * dt) - d) / (u - d);
    // p es una probabilidad: fuera de [0,1] el árbol no es válido
    // (pasa con volatilidad muy baja o tasa muy alta respecto a la volatilidad)
    if (!(p >= 0 && p <= 1)) {
        throw new RangeError(`Probabilidad binomial fuera de [0,1] (p = ${p}). Aumenta la volatilidad o los pasos.`);
    }
    const desc = Math.exp(-r * dt);
    const signo = tipo === 'CALL' ? 1 : -1;

    // Valores al vencimiento
    const valores = new Array(pasos + 1);
    for (let j = 0; j <= pasos; j++) {
        const ST = S * Math.pow(u, j) * Math.pow(d, pasos - j);
        valores[j] = Math.max(signo * (ST - K), 0);
    }
    // Inducción hacia atrás
    for (let i = pasos - 1; i >= 0; i--) {
        for (let j = 0; j <= i; j++) {
            let v = desc * (p * valores[j + 1] + (1 - p) * valores[j]);
            if (americana) {
                const Sij = S * Math.pow(u, j) * Math.pow(d, i - j);
                v = Math.max(v, signo * (Sij - K));
            }
            valores[j] = v;
        }
    }
    return valores[0];
};
