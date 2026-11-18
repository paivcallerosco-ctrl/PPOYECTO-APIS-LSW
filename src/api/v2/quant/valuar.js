// =====================================================================================================
// ARCHIVO: quant/valuar.js  →  MOTOR PARA PONERLE PRECIO A UNA OPCIÓN
// QUÉ: calcula el precio "justo" de una opción y sus griegas con dos modelos: Black-Scholes y Binomial.
// POR QUÉ: así comparamos el precio del mercado contra el teórico (¿está cara o barata?) y medimos el
//          riesgo de la posición (las griegas).
// ORIGEN DE LAS FÓRMULAS:
//   [Black-Scholes] Fischer Black y Myron Scholes (1973), con dividendos de Merton (1973).
//   [CRR] Cox, Ross y Rubinstein (1979): modelo Binomial.
//   [Numerical Recipes] Press y otros, libro "Numerical Recipes": aproximación de la normal acumulada.
//   Todas vienen en John Hull, "Options, Futures, and Other Derivatives" (el libro de referencia).
// VARIABLES QUE SE REPITEN:
//   tipo = 'CALL' o 'PUT'; S = precio de la acción; K = strike; T = años al vencimiento (30 días ≈ 0.082);
//   r = tasa libre de riesgo anual (0.045 = 4.5%); sigma = volatilidad anual (0.30 = 30%);
//   q = dividendos como tasa anual continua (0 si no paga).
// =====================================================================================================
// Motor cuantitativo F0: Black-Scholes, Griegas y Binomial (CRR)

// ---------- Distribución normal ----------
// pdfNormal(x): la "campana de Gauss" (densidad normal estándar) en el punto x.
//   FÓRMULA: e^(−x²/2) / √(2π). Ej. pdfNormal(0) = 1/√(6.283) ≈ 0.3989 (lo más alto de la campana).
export const pdfNormal = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

// Función de distribución acumulada normal (aprox. Numerical Recipes, error < 1.2e-7)
// cdfNormal(x): probabilidad de que una normal estándar salga MENOR que x (área bajo la campana a la izquierda).
//   Ej. cdfNormal(0) = 0.5 (la mitad); cdfNormal(1.96) ≈ 0.975.
//   POR QUÉ esos números raros (1.26551223, 1.00002368, ...): JavaScript no trae esta función, así que se usa
//   la aproximación de la función de error complementaria (erfc) del libro Numerical Recipes, cap. 6.2.
//   Son coeficientes ya calculados por los autores; el error es menor a 0.00000012 [Numerical Recipes].
//   z = |x| / √2 porque erfc trabaja con esa escala; t = 1 / (1 + z/2) es la variable del polinomio.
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
// d1 y d2 de Black-Scholes [Black-Scholes]:
//   d1 = [ ln(S/K) + (r − q + σ²/2) × T ] / (σ × √T)
//   d2 = d1 − σ × √T
//   EN PALABRAS: d2 mide qué tan probable es que la opción termine "en el dinero"; d1 es lo mismo ajustado.
//   EJEMPLO: S = 100, K = 100, T = 1, r = 0.05, σ = 0.20, q = 0
//     → d1 = (0 + (0.05 + 0.02) × 1) / 0.20 = 0.35 ;  d2 = 0.35 − 0.20 = 0.15.
export const d1d2 = (S, K, T, r, sigma, q) => {
    const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * Math.sqrt(T));
    return { d1, d2: d1 - sigma * Math.sqrt(T) };
};

// precioBS: precio teórico de la opción europea [Black-Scholes].
//   CALL = S·e^(−qT)·N(d1) − K·e^(−rT)·N(d2)
//   PUT  = K·e^(−rT)·N(−d2) − S·e^(−qT)·N(−d1)
//   N() = cdfNormal; e^(−rT) = traer el strike del futuro a hoy.
//   EJEMPLO (los números de arriba): CALL = 100 × 0.6368 − 100 × 0.9512 × 0.5596 ≈ 10.45 dólares.
export const precioBS = (tipo, S, K, T, r, sigma, q = 0) => {
    const { d1, d2 } = d1d2(S, K, T, r, sigma, q);
    if (tipo === 'CALL') {
        return S * Math.exp(-q * T) * cdfNormal(d1) - K * Math.exp(-r * T) * cdfNormal(d2);
    }
    return K * Math.exp(-r * T) * cdfNormal(-d2) - S * Math.exp(-q * T) * cdfNormal(-d1);
};

// ---------- Griegas ----------
// Convención: theta por día, vega y rho por cada 1% de cambio
// griegas: cuánto cambia el precio de la opción cuando cambia algo [Black-Scholes, Hull cap. 19].
//   delta = cuánto sube la opción si la acción sube $1.  CALL: e^(−qT)·N(d1)  (entre 0 y 1).
//           PUT: e^(−qT)·(N(d1) − 1)  (entre −1 y 0).  Ej. delta 0.30 → sube 30 centavos por cada dólar.
//   gamma = cuánto cambia la delta si la acción sube $1. Igual para call y put.
//   vega  = cuánto cambia el precio si la volatilidad sube 1 punto (por eso se divide entre 100).
//   theta = cuánto pierde la opción en UN DÍA por el paso del tiempo (anual ÷ 365).
//   rho   = cuánto cambia si la tasa sube 1 punto (÷ 100).
//   VARIABLES: eqT = e^(−qT) y erT = e^(−rT) (se calculan una vez para no repetirlos);
//     termino1 = parte de la theta que es igual en call y put (el desgaste por volatilidad).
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
// precioBinomial: precio de la opción con un ÁRBOL de precios [CRR 1979].
//   IDEA: se parte el tiempo en "pasos" (200); en cada paso la acción sube (×u) o baja (×d).
//   Al final se ve cuánto vale la opción en cada punta y se regresa hacia hoy promediando con probabilidad p.
//   POR QUÉ: sirve para opciones AMERICANAS (que se pueden ejercer antes), que Black-Scholes no cubre.
//   FÓRMULAS [CRR]:  dt = T / pasos ;  u = e^(σ√dt) ;  d = 1/u ;  p = (e^((r−q)·dt) − d) / (u − d)
//   EJEMPLO: σ = 0.30, T = 1, 200 pasos → dt = 0.005, u = e^(0.0212) ≈ 1.0214 (sube 2.14% por paso).
//   VARIABLES: desc = e^(−r·dt) (descuento de un paso); signo = +1 en CALL, −1 en PUT (para usar una sola
//     fórmula: máx(signo × (precio − K), 0)); valores = valor de la opción en cada nodo.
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
    // Valor al vencimiento en cada punta: la acción terminó en S·u^j·d^(pasos−j) (subió j veces, bajó el resto).
    const valores = new Array(pasos + 1);
    for (let j = 0; j <= pasos; j++) {
        const ST = S * Math.pow(u, j) * Math.pow(d, pasos - j);
        valores[j] = Math.max(signo * (ST - K), 0);
    }
    // Inducción hacia atrás
    // Inducción hacia atrás: valor de hoy = descuento × [p × valor si sube + (1 − p) × valor si baja].
    // Si es americana, también se compara contra ejercerla en ese momento y se queda lo que valga más.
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
