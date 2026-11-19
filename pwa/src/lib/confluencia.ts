// =====================================================================================================
// ARCHIVO: pwa/src/lib/confluencia.ts  →  CONFLUENCIA (TENDENCIA + INDICADORES)
// -----------------------------------------------------------------------------------------------------
// EXPONE: CUATE (con ZAID). Lo pidió el profe: "que las señales coincidan para fortalecer la decisión".
// QUÉ HACE: busca un cruce de medias (core de Tendencia) y una señal de RSI o MACD (core de Indicadores) en la MISMA
// dirección y a 5 velas o menos de distancia. Solo combina los resultados de los dos cores; ninguno importa al otro.
// EN PANTALLA: anillo dorado con ★ (coincide 1 indicador) o ★★ (coinciden RSI y MACD) y la fila "Confluencia" en la bitácora.
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================
import type { Confluencia, Cruce, SenalIndicador } from '../types/screener';

/** Velas de distancia máxima entre el cruce y la señal del indicador (antes o después). */
// VENTANA_CONFLUENCIA = 5 velas [Equipo]: una semana bursátil antes o después del cruce.
export const VENTANA_CONFLUENCIA = 5;

// Señales de compra (se alinean con un cruce de COMPRA): RSI en sobreventa y MACD alcista.
const ALCISTAS: SenalIndicador['tipo'][] = ['RSI_SOBREVENTA', 'MACD_ALCISTA'];
// Señales de venta (se alinean con un cruce de VENTA): RSI en sobrecompra y MACD bajista.
const BAJISTAS: SenalIndicador['tipo'][] = ['RSI_SOBRECOMPRA', 'MACD_BAJISTA'];
const NOMBRE: Record<SenalIndicador['tipo'], string> = {
  RSI_SOBREVENTA: 'RSI en sobreventa', RSI_SOBRECOMPRA: 'RSI en sobrecompra', MACD_ALCISTA: 'MACD alcista', MACD_BAJISTA: 'MACD bajista',
};

// cuando: texto "el mismo día", "2 velas después" o "3 velas antes" para el detalle de la bitácora.
const cuando = (d: number) => (d === 0 ? 'el mismo día' : d > 0 ? `${d} ${d === 1 ? 'vela' : 'velas'} después` : `${-d} ${d === -1 ? 'vela' : 'velas'} antes`);

// confluencias: por cada cruce busca las señales alineadas a 5 velas o menos.
// fuerza = 2 si coinciden las dos familias (RSI y MACD) → ★★; 1 si solo una → ★.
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
