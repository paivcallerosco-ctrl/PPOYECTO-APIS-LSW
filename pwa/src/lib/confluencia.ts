// FIC: CONFLUENCIA: un cruce de medias (core de tendencia) y una señal de indicadores (RSI o MACD) en la MISMA dirección y a
// pocas velas de distancia. Cuando coinciden, la señal de compra o venta es más fuerte. Este archivo solo combina los
// resultados de los dos cores; ninguno de ellos importa al otro.
// FIC: Confluence of a trend crossover and an indicator signal in the same direction within a few bars.
import type { Confluencia, Cruce, SenalIndicador } from '../types/screener';

/** Velas de distancia máxima entre el cruce y la señal del indicador (antes o después). */
export const VENTANA_CONFLUENCIA = 5;

const ALCISTAS: SenalIndicador['tipo'][] = ['RSI_SOBREVENTA', 'MACD_ALCISTA'];
const BAJISTAS: SenalIndicador['tipo'][] = ['RSI_SOBRECOMPRA', 'MACD_BAJISTA'];
const NOMBRE: Record<SenalIndicador['tipo'], string> = {
  RSI_SOBREVENTA: 'RSI en sobreventa', RSI_SOBRECOMPRA: 'RSI en sobrecompra', MACD_ALCISTA: 'MACD alcista', MACD_BAJISTA: 'MACD bajista',
};

const cuando = (d: number) => (d === 0 ? 'el mismo día' : d > 0 ? `${d} ${d === 1 ? 'vela' : 'velas'} después` : `${-d} ${d === -1 ? 'vela' : 'velas'} antes`);

export const confluencias = (cruces: Cruce[], senales: SenalIndicador[]): Confluencia[] => {
  const out: Confluencia[] = [];
  for (const c of cruces) {
    const alineadas = (c.tipo === 'COMPRA' ? ALCISTAS : BAJISTAS);
    const cerca = senales.filter((s) => alineadas.includes(s.tipo) && Math.abs(s.idx - c.idx) <= VENTANA_CONFLUENCIA);
    if (!cerca.length) continue;
    const familias = new Set(cerca.map((s) => (s.tipo.startsWith('RSI') ? 'RSI' : 'MACD')));
    out.push({
      idx: c.idx, tipo: c.tipo, precio: c.precio, fuerza: familias.size >= 2 ? 2 : 1, idxInd: cerca.map((s) => s.idx),
      motivo: `Cruce de medias de ${c.tipo === 'COMPRA' ? 'compra' : 'venta'} + ${cerca.map((s) => `${NOMBRE[s.tipo]} (${cuando(s.idx - c.idx)})`).join(' y ')}`,
    });
  }
  return out;
};
