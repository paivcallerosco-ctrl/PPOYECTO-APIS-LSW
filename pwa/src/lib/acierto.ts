// FIC: Acierto contra error de una entrada sugerida, con números reales:
//  - Monte Carlo: de 4,000 caminos del precio (con la IV real), cuántos terminan ganando (acierto) y cuántos no (error).
//  - Backtest: la misma estructura aplicada a los movimientos reales del pasado: en cuántas ventanas habría ganado.
// FIC: Success vs error split (Monte Carlo and backtest) for each suggested entry.
import type { ResultadoBacktest, ResultadoMC } from '../types/screener';

export interface AciertoError {
  acierto: number; // 0..1
  error: number; // 0..1 (= 1 − acierto)
  ganadoras: number;
  total: number;
}

/** Acierto y error del Monte Carlo (siempre suman 100%). */
export const aciertoMonteCarlo = (mc: ResultadoMC): AciertoError => ({
  acierto: mc.probabilidad,
  error: 1 - mc.probabilidad,
  ganadoras: mc.ganadoras,
  total: mc.trayectorias,
});

/** Acierto y error del backtest (null si no hubo ventanas para probar). */
export const aciertoBacktest = (bt: ResultadoBacktest): AciertoError | null =>
  bt.operaciones > 0 ? { acierto: bt.acierto, error: 1 - bt.acierto, ganadoras: bt.ganadoras, total: bt.operaciones } : null;

/** Texto corto: "71.5% acierto · 28.5% error". */
export const textoAcierto = (a: AciertoError, decimales = 1): string =>
  `${(a.acierto * 100).toFixed(decimales)}% acierto · ${(a.error * 100).toFixed(decimales)}% error`;
