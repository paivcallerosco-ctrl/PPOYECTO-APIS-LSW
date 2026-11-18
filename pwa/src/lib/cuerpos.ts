// FIC: Arma lo que se manda al backend para GUARDAR la operación del panel (queda en BORRADOR) con los mismos campos
// que esperan las rutas de cada estrategia (los mismos que arma el backend en body_para_guardar de /recomendaciones).
// Solo se arma si TODAS las patas tienen precio real de la cadena: con precios calculados la orden saldría mal.
// FIC: Builds each strategy's save body from the plan; refuses when any leg lacks a real quote.
import type { Plan } from '../types/screener';
import { TASA } from './quant';

export type Cuerpo = { ok: true; body: Record<string, unknown> } | { ok: false; motivo: string };

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** Umbral de rebalanceo de Gamma Scalping en acciones (el mismo que usa el backend en sus recomendaciones). */
export const UMBRAL_DELTA_GAMMA = 10;

export const cuerpoParaGuardar = (plan: Plan): Cuerpo => {
  const opciones = plan.piernas.filter((p) => p.tipo !== 'ACCION');
  const sinPrecio = opciones.filter((p) => !p.cotizada);
  if (sinPrecio.length) {
    return { ok: false, motivo: `Sin cotización real para ${sinPrecio.map((p) => `${p.tipo.toLowerCase()} ${p.strike} (${p.vence})`).join(', ')}. Elige un strike y una fecha que existan en la cadena.` };
  }
  const n = plan.input.contratos;
  if (!Number.isInteger(n) || n < 1) return { ok: false, motivo: 'Los contratos deben ser un entero mayor o igual a 1.' };

  switch (plan.estrategia) {
    case 'wheel': {
      const put = opciones[0];
      return { ok: true, body: { ticker: plan.ticker, tipo_operacion: 'CASH_SECURED_PUT', strike: put.strike, fecha_vencimiento: put.vence, prima_cobrada: r4(put.prima), contratos: n } };
    }
    case 'pmcc': {
      const larga = opciones.find((p) => p.accion === 'COMPRA')!;
      const corta = opciones.find((p) => p.accion === 'VENTA')!;
      if (!(corta.strike > larga.strike)) return { ok: false, motivo: 'La call corta debe tener un strike mayor que la LEAPS.' };
      if (!(corta.vence < larga.vence)) return { ok: false, motivo: 'La call corta debe vencer antes que la LEAPS.' };
      return {
        ok: true,
        body: {
          ticker: plan.ticker, precio_subyacente: r2(plan.spot), k_leaps: larga.strike, k_short: corta.strike,
          fecha_leaps: larga.vence, fecha_short: corta.vence, prima_leaps: r4(larga.prima), prima_short: r4(corta.prima),
          volatilidad: r4(larga.iv), tasa_libre_riesgo: TASA,
        },
      };
    }
    case 'ratio_backspread': {
      // K1 = la pata de 1 contrato; K2 = la de 2 (calls, K1 < K2)
      const p1 = opciones.find((p) => p.cantidad === 1)!;
      const p2 = opciones.find((p) => p.cantidad === 2)!;
      if (!(p1.strike < p2.strike)) return { ok: false, motivo: 'En calls K1 debe ser menor que K2.' };
      return {
        ok: true,
        body: {
          ticker: plan.ticker, variante: plan.variante, tipo: 'CALL', k1: p1.strike, k2: p2.strike, ratio: { corto: 1, largo: 2 },
          mercado: { precio_subyacente: r2(plan.spot), fecha_vencimiento: p1.vence, volatilidad: r4(p1.iv), tasa_libre_riesgo: TASA },
          primas: { k1: r4(p1.prima), k2: r4(p2.prima) },
          ...(p1.occ && p2.occ ? { simbolos_occ: { k1: p1.occ, k2: p2.occ } } : {}),
        },
      };
    }
    case 'gamma_scalping': {
      const call = opciones.find((p) => p.tipo === 'CALL')!;
      const put = opciones.find((p) => p.tipo === 'PUT')!;
      return {
        ok: true,
        body: {
          ticker: plan.ticker, estructura: 'STRADDLE', strike: call.strike, fecha_vencimiento: call.vence, cantidad_contratos: n, accion_inicial: 'COMPRA',
          primas: { call: r2(call.prima), put: r2(put.prima) }, ivs: { call: r4(call.iv), put: r4(put.iv) },
          umbral_delta_acciones: UMBRAL_DELTA_GAMMA,
          mercado: { precio_subyacente: r2(plan.spot), tasa_libre_riesgo: TASA, volatilidad: r4((call.iv + put.iv) / 2) },
        },
      };
    }
    default:
      return { ok: false, motivo: 'Estrategia desconocida.' };
  }
};
