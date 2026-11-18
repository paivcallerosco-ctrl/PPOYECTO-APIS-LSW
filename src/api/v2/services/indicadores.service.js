// =====================================================================================================
// ARCHIVO: services/indicadores.service.js  →  INDICADORES TÉCNICOS DE UNA EMPRESA
// QUÉ HACE: pide las velas diarias al broker y se las pasa a quant/resumenTecnico.js, que calcula todo.
// POR QUÉ AQUÍ NO HAY FÓRMULAS: este archivo solo trae datos; las cuentas (RSI, MACD, EMA, ADX, Bollinger)
//   viven en quant/ para poder probarlas sin internet.
// PESOS DEL RESUMEN (ver quant/resumenTecnico.js): tendencia 40 %, MACD 35 %, RSI 25 % → puntaje de −1 a +1.
// =====================================================================================================
// GET /indicadores?ticker=NVDA: indicadores técnicos de una empresa (RSI, MACD, EMA20, ADX y Bollinger),
// su resumen explicable (sesgo y aporte de cada indicador) y el efecto en cada estrategia.
// La matemática vive en quant/indicadores.js; aquí se piden las barras al broker seleccionado.
import boom from '@hapi/boom';
import { etiquetaBroker, getBrokerDatos as getBroker } from './brokers/index.js';
import { obtenerContexto } from '../../../middlewares/contexto.middleware.js';
import { analizarTecnico, efectoTecnicoEnEstrategia } from '../quant/resumenTecnico.js';
import { BARRAS_INDICADORES, DIAS_CALENDARIO_INDICADORES } from '../quant/parametrosIndicadores.js';


export const obtenerIndicadores = async (query = {}) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=NVDA).');
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');

    // BARRAS_INDICADORES y DIAS_CALENDARIO_INDICADORES salen de quant/parametrosIndicadores.js (cuántas velas se necesitan).
    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe: '1Day', limit: BARRAS_INDICADORES, dias: DIAS_CALENDARIO_INDICADORES, feed: 'iex',
    });
    const lista = barras?.[ticker] ?? [];
    if (!lista.length) throw boom.notFound(`${etiquetaBroker()} no tiene barras diarias de ${ticker}: revisa que el ticker exista.`);

    const tecnico = analizarTecnico(lista);

    return {
        ticker,
        calculado_en: new Date().toISOString(),
        temporalidad: '1 día',
        fuente_barras: obtenerContexto().datosRespaldo?.includes('velas') ? 'alpaca_respaldo' : String(obtenerContexto().broker ?? 'alpaca'),
        ultima_barra: tecnico.fecha_ultima_barra,
        ...tecnico,
        // Para cada estrategia dice si el técnico le ayuda o le estorba (ej. alcista ayuda al PMCC).
        efecto_por_estrategia: Object.fromEntries(
            ['wheel', 'pmcc', 'ratio', 'backspread', 'gamma_scalping'].map((e) => [e, efectoTecnicoEnEstrategia(tecnico, e)])
        ),
        nota: 'Indicadores calculados con precios de cierre pasados (son rezagados). El puntaje va de −1 (bajista) a +1 '
            + '(alcista): tendencia 40%, MACD 35%, RSI 25%. El ADX mide la fuerza de la tendencia. Información educativa.',
    };
};