// FIC: Semáforo de compatibilidad de cada estrategia (verde / amarillo / rojo) con el motivo en palabras.
// No calcula nada nuevo: se basa en lo que ya sale de evaluar() en cores.ts (vetos, compatibilidad, Monte Carlo,
// core de liquidez, cores sin datos y si el contrato tiene precios reales) y en el motivo del recomendador cuando
// no encontró contrato.
// FIC: Traffic light per strategy built from the existing evaluation (vetoes, score, liquidity, data coverage).
import type { Evaluacion } from '../types/screener';

export type Luz = 'VERDE' | 'AMARILLO' | 'ROJO';

/**
 * Umbrales del semáforo (todos en un solo lugar):
 *  - compatVerde 62 y probVerde 50%: los mismos que evaluar() usa para OPERABLE → verde = "se puede operar".
 *  - compatMinima 50: el mismo corte de VIGILAR; por debajo la estrategia NO cumple (rojo).
 *  - liquidezMinima 30: si el core de liquidez califica < 30/100 la orden se llenaría caro o no se llenaría (rojo).
 *  - coresSinDatos 2: con 2 o más cores sin datos la calificación es parcial (amarillo, aunque salga alta).
 */
export const UMBRALES_SEMAFORO = {
  compatVerde: 62,
  probVerde: 0.5,
  compatMinima: 50,
  liquidezMinima: 30,
  coresSinDatos: 2,
} as const;

export interface Semaforo {
  luz: Luz;
  /** Texto corto: "Cumple", "Cumple con advertencias" o "No cumple" */
  titulo: string;
  /** Por qué (para el texto rojo / amarillo y el tooltip) */
  motivo: string;
}

// Porcentaje TRUNCADO: 49.6% se muestra 49% (redondeado diría "50%" y parecería que sí llega al 50%).
const pct0 = (x: number) => `${Math.floor(x * 100 + 1e-9)}%`;
// Compatibilidad con 1 decimal TRUNCADO: 61.96 se muestra 61.9 (redondeado diría "62.0" y parecería que sí llega a 62).
const c1 = (x: number) => (Math.floor(x * 10) / 10).toFixed(1);

/**
 * Semáforo de una estrategia. ev = su evaluación (null si no hay contrato). descartada = motivo del recomendador
 * cuando no encontró contrato; error = por qué no llegaron los datos. Regresa null mientras todavía se califica.
 */
export const semaforo = (ev: Evaluacion | null, extra: { descartada?: string | null; error?: string | null; avisoCapital?: string | null } = {}): Semaforo | null => {
  const s = semaforoBase(ev, extra);
  // Contrato que NO cabe en el poder de compra de tu cuenta: nunca verde (el broker rechazaría la orden). Si ya era
  // amarillo se agrega el aviso; el rojo se queda rojo.
  if (s && extra.avisoCapital && s.luz !== 'ROJO') {
    return { luz: 'AMARILLO', titulo: 'Cumple con advertencias', motivo: s.luz === 'VERDE' ? `no cabe en tu cuenta: ${extra.avisoCapital}` : `${s.motivo} · no cabe en tu cuenta: ${extra.avisoCapital}` };
  }
  return s;
};

const semaforoBase = (ev: Evaluacion | null, extra: { descartada?: string | null; error?: string | null } = {}): Semaforo | null => {
  const U = UMBRALES_SEMAFORO;
  if (!ev) {
    if (extra.descartada) return { luz: 'ROJO', titulo: 'No cumple', motivo: extra.descartada };
    if (extra.error) return { luz: 'AMARILLO', titulo: 'Datos parciales', motivo: `no llegaron los datos para calificarla (${extra.error})` };
    return null;
  }
  if (ev.vetos.length) return { luz: 'ROJO', titulo: 'No cumple', motivo: ev.vetos.join(' · ') };
  // El core de liquidez solo cuenta si está encendido (si el usuario lo apagó, no tumba la estrategia)
  const liq = ev.puntajes.find((p) => p.id === 'liquidez');
  const liqActivo = !ev.coresActivos || ev.coresActivos.includes('liquidez');
  if (liqActivo && liq && !liq.sinDatos && liq.sub < U.liquidezMinima) {
    return { luz: 'ROJO', titulo: 'No cumple', motivo: `liquidez baja (${liq.sub.toFixed(0)}/100, mínimo ${U.liquidezMinima}): la orden se llenaría caro o no se llenaría` };
  }
  // Cores apagados: no hay compatibilidad que medir; se califica solo con las reglas (vetos, ya revisados arriba) y la
  // probabilidad de ganar. Verde si la probabilidad llega a 50%; si no, amarillo. Nunca rojo por "compatibilidad 0".
  if (ev.sinCores) {
    const base = 'cores apagados: se califica solo con las reglas de la estrategia y la probabilidad de ganar';
    const avisosSin: string[] = [];
    if (ev.mc.probabilidad < U.probVerde) avisosSin.push(`probabilidad de ganar ${pct0(ev.mc.probabilidad)} (verde desde ${pct0(U.probVerde)})`);
    if (!ev.plan.cotizado) avisosSin.push('alguna pata sin cotización real (precio estimado)');
    return avisosSin.length
      ? { luz: 'AMARILLO', titulo: 'Cumple con advertencias', motivo: `${base} · ${avisosSin.join(' · ')}` }
      : { luz: 'VERDE', titulo: 'Cumple', motivo: `${base} · probabilidad de ganar ${pct0(ev.mc.probabilidad)}, sin vetos` };
  }
  if (ev.compatibilidad < U.compatMinima) {
    return { luz: 'ROJO', titulo: 'No cumple', motivo: `compatibilidad ${c1(ev.compatibilidad)} (mínimo ${U.compatMinima})` };
  }
  const avisos: string[] = [];
  if (ev.compatibilidad < U.compatVerde) avisos.push(`compatibilidad media ${c1(ev.compatibilidad)} (verde desde ${U.compatVerde})`);
  if (ev.mc.probabilidad < U.probVerde) avisos.push(`probabilidad de ganar ${pct0(ev.mc.probabilidad)} (verde desde ${pct0(U.probVerde)})`);
  if (!ev.plan.cotizado) avisos.push('alguna pata sin cotización real (precio estimado)');
  const sinDatos = ev.puntajes.filter((p) => p.sinDatos).length;
  if (sinDatos >= U.coresSinDatos) avisos.push(`${sinDatos} cores sin datos (calificación parcial)`);
  if (avisos.length) return { luz: 'AMARILLO', titulo: 'Cumple con advertencias', motivo: avisos.join(' · ') };
  return { luz: 'VERDE', titulo: 'Cumple', motivo: `compatibilidad ${c1(ev.compatibilidad)} y probabilidad de ganar ${pct0(ev.mc.probabilidad)}, sin vetos` };
};

/**
 * Semáforo con solo el puntaje del recomendador del backend (panel de Recomendaciones del Mercado, donde todavía no
 * se califica con los cores). Mismos cortes de compatibilidad.
 */
export const semaforoPuntaje = (puntaje: number | null | undefined): Semaforo | null => {
  if (typeof puntaje !== 'number' || !Number.isFinite(puntaje)) return null;
  const U = UMBRALES_SEMAFORO;
  if (puntaje >= U.compatVerde) return { luz: 'VERDE', titulo: 'Cumple', motivo: `puntaje del recomendador ${puntaje.toFixed(1)}` };
  if (puntaje >= U.compatMinima) return { luz: 'AMARILLO', titulo: 'Cumple con advertencias', motivo: `puntaje medio del recomendador ${puntaje.toFixed(1)} (verde desde ${U.compatVerde})` };
  return { luz: 'ROJO', titulo: 'No cumple', motivo: `puntaje del recomendador ${puntaje.toFixed(1)} (mínimo ${U.compatMinima})` };
};
