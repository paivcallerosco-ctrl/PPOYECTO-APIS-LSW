// GET /indicadores?ticker=NVDA: indicadores técnicos de una empresa (RSI, MACD, EMA20, ADX y Bollinger),
// su resumen explicable (sesgo y aporte de cada indicador) y el efecto en cada estrategia.
// La matemática vive en quant/indicadores.js; aquí solo se piden las barras a Alpaca.
import boom from '@hapi/boom';
import { etiquetaBroker, getBroker } from './brokers/index.js';
import { analizarTecnico, efectoTecnicoEnEstrategia } from '../quant/indicadores.js';

const BARRAS = 200;        // ~10 meses de días hábiles: suficiente para que EMA, RSI y ADX se estabilicen
const DIAS_CALENDARIO = 300;

export const obtenerIndicadores = async (query = {}) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=NVDA).');
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');

    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe: '1Day', limit: BARRAS, dias: DIAS_CALENDARIO, feed: 'iex',
    });
    const lista = barras?.[ticker] ?? [];
    if (!lista.length) throw boom.notFound(`${etiquetaBroker()} no tiene barras diarias de ${ticker}: revisa que el ticker exista.`);

    const tecnico = analizarTecnico(lista);

    return {
        ticker,
        calculado_en: new Date().toISOString(),
        temporalidad: '1 día',
        ultima_barra: lista[lista.length - 1]?.t ?? null,
        ...tecnico,
        efecto_por_estrategia: Object.fromEntries(
            ['wheel', 'pmcc', 'ratio', 'backspread', 'gamma_scalping'].map((e) => [e, efectoTecnicoEnEstrategia(tecnico, e)])
        ),
        nota: 'Indicadores calculados con precios de cierre pasados (son rezagados). El puntaje va de −1 (bajista) a +1 '
            + '(alcista): tendencia 40%, MACD 35%, RSI 25%. El ADX mide la fuerza de la tendencia. Información educativa.',
    };
};