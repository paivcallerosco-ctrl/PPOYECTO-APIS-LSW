// FIC: Black-Scholes, griegas y selección de strike por delta. Misma convención que quant/valuar.js del backend:
// T en años, r y σ en decimal, theta por día, vega por 1 punto de IV.
// FIC: Black-Scholes, greeks and strike-by-delta; same conventions as the backend quant module.

export const TASA = 0.05; // tasa libre de riesgo usada por el backend (5%, tasa_libre_riesgo de las recomendaciones)

export const normPdf = (x: number): number => Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);

// FIC: CDF normal, Abramowitz & Stegun 26.2.17. Se multiplica por φ(|x|) (no por 1−φ): bug histórico T1100.
// FIC: Normal CDF (A&S 26.2.17); multiplies by φ(|x|), not (1−φ) — historical bug T1100.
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

export const pasoStrike = (S: number): number => (S < 25 ? 0.5 : S < 100 ? 1 : S < 250 ? 2.5 : 5);
export const redondearStrike = (K: number, paso: number): number => Math.round(K / paso) * paso;

/** Strike de la cadena (paso estándar) cuyo |delta| queda más cerca del objetivo. */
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

export const limitar = (x: number, a = 0, b = 100): number => Math.min(b, Math.max(a, x));
