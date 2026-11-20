// FIC: Referencia visual del OBJETIVO de cada estrategia ("¿Cómo funciona?"): un ejemplo de libro con S = 100,
// IV 30% y r 5% (no son datos de la empresa abierta) para dibujar su diagrama de pago y explicarla en 3 líneas.
// Las primas del ejemplo salen de Black-Scholes (lib/quant.ts); el P/L se mide al vencimiento de la pata más corta y
// las patas que siguen vivas (la LEAPS del PMCC) se valúan con Black-Scholes con el tiempo que les resta.
// FIC: Textbook payoff examples for the 4 strategies (illustrative, not live data).
import type { StrategyId } from '../types/screener';
import { blackScholes } from './quant';

export interface PiernaEjemplo {
  tipo: 'CALL' | 'PUT' | 'ACCION';
  /** + compra, − venta (en contratos; ACCION en múltiplos de 100 acciones = 1 contrato) */
  cantidad: number;
  strike: number;
  /** Años que dura la pata desde hoy */
  T: number;
}

export interface GuiaEstrategia {
  id: StrategyId;
  objetivo: string;
  sesgo: 'ALCISTA' | 'NEUTRAL' | 'VOLATILIDAD';
  comoGana: string;
  riesgo: string;
  piernas: PiernaEjemplo[];
  /** Texto bajo el diagrama: qué patas son */
  ejemplo: string;
}

// Parámetros del ejemplo (iguales a los casos de referencia de CLAUDE.md)
export const S0 = 100;
export const IV_EJEMPLO = 0.3;

export const GUIAS: Record<StrategyId, GuiaEstrategia> = {
  wheel: {
    id: 'wheel', sesgo: 'NEUTRAL', objetivo: 'Neutral a alcista: cobrar primas con una acción que sí quieres tener.',
    comoGana: 'Vende un put fuera del dinero y se queda la prima si el precio no baja del strike; si lo asignan compra la acción más barata y vende calls cubiertas.',
    riesgo: 'Una caída fuerte: terminas con la acción y pierdes como accionista (menos las primas cobradas).',
    piernas: [{ tipo: 'PUT', cantidad: -1, strike: 95, T: 30 / 365 }],
    ejemplo: 'Ejemplo: vende 1 put 95 a 30 días.',
  },
  pmcc: {
    id: 'pmcc', sesgo: 'ALCISTA', objetivo: 'Alcista moderado: como calls cubiertas, pero con una LEAPS en vez de 100 acciones.',
    comoGana: 'La LEAPS (Δ ≥ 0.80) sube con la acción y cada mes se vende una call corta fuera del dinero que va pagando el costo.',
    riesgo: 'Que la acción caiga: la LEAPS pierde valor. Si sube de golpe arriba de la corta, la ganancia queda topada.',
    piernas: [{ tipo: 'CALL', cantidad: 1, strike: 80, T: 1.5 }, { tipo: 'CALL', cantidad: -1, strike: 110, T: 30 / 365 }],
    ejemplo: 'Ejemplo: compra call 80 a 18 meses + vende call 110 a 30 días (P/L al vencer la corta).',
  },
  ratio_backspread: {
    id: 'ratio_backspread', sesgo: 'VOLATILIDAD', objetivo: 'Movimiento grande (backspread) o precio quieto cerca del strike vendido (ratio).',
    comoGana: 'Backspread: vende 1 call 100 y compra 2 calls 110; si se dispara gana sin límite y si cae se queda el crédito.',
    riesgo: 'Que termine justo en el strike comprado (110): ahí está la pérdida máxima. El ratio 1×2 al revés tiene pérdida ilimitada.',
    piernas: [{ tipo: 'CALL', cantidad: -1, strike: 100, T: 0.25 }, { tipo: 'CALL', cantidad: 2, strike: 110, T: 0.25 }],
    ejemplo: 'Ejemplo: call backspread V1 C100 / C2 C110 a 3 meses.',
  },
  gamma_scalping: {
    id: 'gamma_scalping', sesgo: 'VOLATILIDAD', objetivo: 'Volatilidad sin apostar a una dirección: largo gamma y delta neutral.',
    comoGana: 'Compra un straddle en el dinero y compra/vende acciones para quedar delta 0; cada rebalanceo "cobra" el movimiento si la volatilidad real supera a la implícita.',
    riesgo: 'Que el precio se quede quieto: el theta (paso del tiempo) se come la prima pagada.',
    piernas: [{ tipo: 'CALL', cantidad: 1, strike: 100, T: 30 / 365 }, { tipo: 'PUT', cantidad: 1, strike: 100, T: 30 / 365 }],
    ejemplo: 'Ejemplo: straddle 100 a 30 días, sin contar los rebalanceos (que suman a favor si se mueve).',
  },
};

/** Prima de entrada de una pata del ejemplo (Black-Scholes con S0 e IV_EJEMPLO). */
export const primaEjemplo = (p: PiernaEjemplo): number => (p.tipo === 'ACCION' ? S0 : blackScholes(p.tipo, S0, p.strike, p.T, IV_EJEMPLO).precio);

/**
 * Curva de P/L por acción en el vencimiento de la pata más corta, de `desde` a `hasta` con `n` puntos.
 * Las patas más largas se valúan con Black-Scholes con el tiempo que les queda.
 */
export const curvaPayoff = (piernas: PiernaEjemplo[], desde = 60, hasta = 140, n = 81): { S: number; pl: number }[] => {
  const primas = piernas.map(primaEjemplo);
  const tCorta = Math.min(...piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.T));
  return Array.from({ length: n }, (_, i) => {
    const S = desde + ((hasta - desde) * i) / (n - 1);
    const pl = piernas.reduce((suma, p, k) => {
      const valor = p.tipo === 'ACCION' ? S : blackScholes(p.tipo, S, p.strike, Math.max(0, p.T - tCorta), IV_EJEMPLO).precio;
      return suma + p.cantidad * (valor - primas[k]);
    }, 0);
    return { S, pl };
  });
};
