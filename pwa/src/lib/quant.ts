// =====================================================================================================
// ARCHIVO: pwa/src/lib/quant.ts  →  BLACK-SCHOLES, GRIEGAS Y STRIKE POR DELTA
// -----------------------------------------------------------------------------------------------------
// LO USA: PABLO (Precio y griegas) a través de strategies.ts, y el Monte Carlo (TASA). limitar() lo usan todos los cores.
// QUÉ HACE: precio teórico de una opción y sus griegas cuando un contrato no tiene cotización real, y busca el strike
// con el delta más cercano. Misma convención que quant/valuar.js del backend: T en años, r y σ en decimal,
// theta por día y vega por 1 punto de IV.
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================

// TASA = 5% [Equipo]: tasa libre de riesgo que usa el backend (tasa_libre_riesgo de las recomendaciones).
export const TASA = 0.05; // tasa libre de riesgo usada por el backend (5%, tasa_libre_riesgo de las recomendaciones)

// normPdf: densidad de la normal estándar φ(x) = e^(−x²/2) / √(2π) [Estándar].
export const normPdf = (x: number): number => Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);

// FIC: CDF normal, Abramowitz & Stegun 26.2.17. Se multiplica por φ(|x|) (no por 1−φ): bug histórico T1100.
// FIC: Normal CDF (A&S 26.2.17); multiplies by φ(|x|), not (1−φ) — historical bug T1100.
// normCdf: probabilidad acumulada de la normal N(x) con la aproximación de Abramowitz y Stegun 26.2.17 [Estándar].
// 0.2316419, 0.31938153, −0.356563782, 1.781477937, −1.821255978 y 1.330274429 son los coeficientes del libro
// (error menor a 0.0000001).
export const normCdf = (x: number): number => {
  const k = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  const cola = normPdf(Math.abs(x)) * poly;
  return x >= 0 ? 1 - cola : cola;
};

export type TipoOpcion = 'CALL' | 'PUT';

export interface ResultadoBS {
  precio: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
}

// blackScholes [Estándar, Black-Scholes-Merton 1973]:
//   d1 = (ln(S/K) + (r + σ²/2)·T) / (σ·√T) · d2 = d1 − σ·√T
//   CALL = S·N(d1) − K·e^(−rT)·N(d2) · PUT = K·e^(−rT)·N(−d2) − S·N(−d1)
//   delta CALL = N(d1), PUT = N(d1) − 1 · gamma = φ(d1) / (S·σ·√T)
//   theta ÷ 365 = por día · vega ÷ 100 = por 1 punto de IV.
// Si ya venció (T ≤ 0) la opción vale solo lo que tiene dentro del dinero.
export const blackScholes = (tipo: TipoOpcion, S: number, K: number, T: number, sigma: number, r = TASA): ResultadoBS => {
  if (T <= 0 || sigma <= 0) {
    const intr = tipo === 'CALL' ? Math.max(S - K, 0) : Math.max(K - S, 0);
    const delta = tipo === 'CALL' ? (S > K ? 1 : 0) : S < K ? -1 : 0;
    return { precio: intr, delta, gamma: 0, theta: 0, vega: 0 };
  }
  const raiz = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * raiz);
  const d2 = d1 - sigma * raiz;
  const desc = Math.exp(-r * T);
  const pdf = normPdf(d1);
  const gamma = pdf / (S * sigma * raiz);
  const vega = (S * pdf * raiz) / 100;
  if (tipo === 'CALL') {
    return {
      precio: S * normCdf(d1) - K * desc * normCdf(d2),
      delta: normCdf(d1),
      gamma,
      theta: (-(S * pdf * sigma) / (2 * raiz) - r * K * desc * normCdf(d2)) / 365,
      vega,
    };
  }
  return {
    precio: K * desc * normCdf(-d2) - S * normCdf(-d1),
    delta: normCdf(d1) - 1,
    gamma,
    theta: (-(S * pdf * sigma) / (2 * raiz) + r * K * desc * normCdf(-d2)) / 365,
    vega,
  };
};

// pasoStrike [Equipo, aprox. a los saltos comunes del mercado]: precio < $25 → 0.5; < $100 → 1; < $250 → 2.5; si no → 5.
export const pasoStrike = (S: number): number => (S < 25 ? 0.5 : S < 100 ? 1 : S < 250 ? 2.5 : 5);
export const redondearStrike = (K: number, paso: number): number => Math.round(K / paso) * paso;

/** Strike de la cadena (paso estándar) cuyo |delta| queda más cerca del objetivo. */
// strikePorDelta: prueba strikes de 35% a 200% del precio, de paso en paso, y se queda con el de |delta| más cercano.
export const strikePorDelta = (tipo: TipoOpcion, S: number, T: number, sigma: number, deltaAbs: number): number => {
  const paso = pasoStrike(S);
  let mejor = redondearStrike(S, paso);
  let error = Infinity;
  for (let K = redondearStrike(S * 0.35, paso); K <= S * 2; K += paso) {
    const d = Math.abs(blackScholes(tipo, S, K, T, sigma).delta);
    const e = Math.abs(d - deltaAbs);
    if (e < error) {
      error = e;
      mejor = K;
    }
  }
  return Number(mejor.toFixed(2));
};

// limitar: recorta un número entre a y b (por defecto 0 y 100). Por eso ninguna calificación pasa de 100 ni baja de 0.
export const limitar = (x: number, a = 0, b = 100): number => Math.min(b, Math.max(a, x));
