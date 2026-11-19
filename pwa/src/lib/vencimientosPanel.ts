// FIC: Elegir CUALQUIER vencimiento real en el panel operativo. La lista sale de GET /cadenas-opciones/:ticker/vencimientos
// (todas las fechas que Alpaca tiene listadas: semanales, mensuales y trimestrales). Aquí van las reglas puras:
// el vencimiento real más cercano a N días y el aviso (amarillo) cuando N queda fuera del rango usual de la estrategia.
// FIC: Pure helpers for picking any real expiration (nearest to N days, usual-range warning).
import type { StrategyId } from '../types/screener';

/** Plazo máximo del contrato al armarlo en el panel: 1 año (365 días) [pedido del profesor]. Es el mismo valor que
 * MAX_DIAS_CONTRATO del backend (src/api/v2/services/vencimientos.service.js); si cambia, cambiar los dos.
 * La LEAPS del PMCC es la pata larga y no se elige aquí (por definición dura más de un año). */
export const DIAS_MAX_CONTRATO = 365;

/** Solo los vencimientos de 1 a DIAS_MAX_CONTRATO días. */
export const dentroDelMaximo = (lista: VencimientoReal[]): VencimientoReal[] => lista.filter((v) => v.dias >= 1 && v.dias <= DIAS_MAX_CONTRATO);

export interface VencimientoReal { fecha: string; dias: number; tipo: 'SEMANAL' | 'MENSUAL' | 'TRIMESTRAL'; contratos: number }

/**
 * Rango usual de días al vencimiento de la pata principal de cada estrategia [Equipo, ver experto-finanzas]:
 *  - Wheel: put vendido de 21 a 45 días (el theta cobra más rápido en ese tramo).
 *  - PMCC: call corta de 21 a 60 días (y siempre antes que la LEAPS).
 *  - Ratio / Backspread: 21 a 60 días.
 *  - Gamma Scalping: straddle comprado de 21 a 90 días (con menos de 3 semanas el theta se come la prima muy rápido;
 *    el recomendador suele elegir el mensual de ~1 mes).
 * Fuera del rango se permite, pero el panel avisa en amarillo.
 */
export const RANGO_DTE: Record<StrategyId, [number, number]> = {
  wheel: [21, 45],
  pmcc: [21, 60],
  ratio_backspread: [21, 60],
  gamma_scalping: [21, 90],
};

/** El vencimiento real cuya distancia en días a `dias` es la menor (empate: el más corto). null si la lista está vacía. */
export const vencimientoMasCercano = (lista: VencimientoReal[], dias: number): VencimientoReal | null =>
  lista.reduce<VencimientoReal | null>((m, v) => (m == null || Math.abs(v.dias - dias) < Math.abs(m.dias - dias) ? v : m), null);

/** Aviso en amarillo si el vencimiento elegido sale del rango usual de la estrategia (o la corta del PMCC no vence antes de la LEAPS). */
export const avisoVencimiento = (estrategia: StrategyId, dias: number, opc: { fecha?: string; venceLeaps?: string | null } = {}): string | null => {
  if (estrategia === 'pmcc' && opc.fecha && opc.venceLeaps && opc.fecha >= opc.venceLeaps) {
    return 'La call corta debe vencer ANTES que la LEAPS: elige una fecha más cercana.';
  }
  const [min, max] = RANGO_DTE[estrategia];
  if (dias < min) return `${dias} días es menos de lo usual para esta estrategia (${min} a ${max}): el tiempo corre muy rápido y el riesgo de un movimiento de último momento es mayor.`;
  if (dias > max) return `${dias} días es más de lo usual para esta estrategia (${min} a ${max}): se puede, pero la prima por día es menor y el capital queda más tiempo comprometido.`;
  return null;
};
