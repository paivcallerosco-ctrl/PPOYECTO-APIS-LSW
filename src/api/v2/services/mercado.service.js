// =====================================================================================================
// ARCHIVO: services/mercado.service.js  →  VELAS DIARIAS PARA LA GRÁFICA
// QUÉ HACE: pide al broker las velas OHLCV (o = apertura, h = máximo, l = mínimo, c = cierre, v = volumen)
//   y las regresa ordenadas de la más vieja a la más nueva.
// =====================================================================================================
// GET /mercado/barras?ticker=TSLA&dias=200: velas diarias (OHLCV); con &timeframe=5Min|15Min|30Min|1Hour, intradía de una empresa para la gráfica de la PWA.
// Las pide al broker de la petición (x-broker; sin cabecera, Alpaca con feed IEX) y las regresa ordenadas de la más
// vieja a la más nueva: [{ t, o, h, l, c, v }].
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker, nombreBroker } from './brokers/index.js'; // respaldo de Alpaca si el broker no da velas

// 200 velas por defecto ≈ 9.5 meses bursátiles (252 hábiles = 1 año) [Equipo]: suficiente para ver la tendencia; máximo 500 (≈ 2 años).
export const DIAS_POR_DEFECTO = 200;
export const DIAS_MAX = 500;

// Temporalidades que acepta ?timeframe= (los nombres son los de Alpaca). 1Day es la de siempre (velas diarias).
// Las intradía solo las usa la VISTA de la gráfica (5H, 1D, 1S); los cores y el análisis siguen con velas diarias.
//   diasAtras = días de calendario hacia atrás que se piden: cubren fines de semana y feriados para que siempre
//               llegue al menos la última sesión completa (ej. un lunes antes de abrir, 5Min trae el viernes).
//   porDefecto = velas que se regresan si no se manda ?limite= (las más recientes).
export const TEMPORALIDADES = {
    '5Min': { etiqueta: '5 minutos', diasAtras: 7, porDefecto: 400 },
    '15Min': { etiqueta: '15 minutos', diasAtras: 12, porDefecto: 400 },
    '30Min': { etiqueta: '30 minutos', diasAtras: 14, porDefecto: 300 },
    '1Hour': { etiqueta: '1 hora', diasAtras: 21, porDefecto: 300 },
};
// Límite de velas intradía por petición [Equipo]: 1000 velas de 5 min ≈ 2.5 semanas con horario extendido.
export const LIMITE_INTRADIA_MAX = 1000;
// El plan gratuito de Alpaca no deja pedir los últimos 15 minutos (datos SIP recientes): la ventana termina 15 min antes.
const RETRASO_MS = 15 * 60 * 1000;
const DIA_MS = 86400000;

const limpiar = (barras, ticker) => (barras?.[ticker] ?? [])
    .map((b) => ({ t: b.t, o: Number(b.o), h: Number(b.h), l: Number(b.l), c: Number(b.c), v: Number(b.v) }))
    // Se descartan velas con algún precio que no sea número.
    .filter((b) => [b.o, b.h, b.l, b.c].every(Number.isFinite))
    .sort((a, b) => String(a.t).localeCompare(String(b.t)));

// GET /mercado/barras?ticker=TSLA&timeframe=5Min&limite=200: velas intradía (t con fecha y hora UTC).
// Fuera de horario de mercado regresa la última sesión disponible (no es error).
const barrasIntradia = async (ticker, timeframe, query, ahora) => {
    const tf = TEMPORALIDADES[timeframe];
    let limite = tf.porDefecto;
    if (query.limite !== undefined && query.limite !== '') {
        limite = Number(query.limite);
        if (!Number.isInteger(limite) || limite < 10 || limite > LIMITE_INTRADIA_MAX) {
            throw boom.badRequest(`limite debe ser un entero entre 10 y ${LIMITE_INTRADIA_MAX} (velas).`);
        }
    }
    const fin = new Date(ahora.getTime() - RETRASO_MS);
    const inicio = new Date(ahora.getTime() - tf.diasAtras * DIA_MS);
    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe, limit: limite, feed: 'iex', inicio: inicio.toISOString(), fin: fin.toISOString(),
    });
    const lista = limpiar(barras, ticker);
    if (!lista.length) throw boom.notFound(`El broker no tiene velas de ${tf.etiqueta} de ${ticker} en los últimos ${tf.diasAtras} días.`);
    return {
        ticker,
        broker: nombreBroker('alpaca'),
        temporalidad: tf.etiqueta,
        timeframe,
        intradia: true,
        total: lista.length,
        ultima_barra: lista[lista.length - 1].t,
        barras: lista,
    };
};

export const obtenerBarras = async (query = {}, ahora = new Date()) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=TSLA).');
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');

    const timeframe = query.timeframe === undefined || query.timeframe === '' ? '1Day' : String(query.timeframe).trim();
    if (timeframe !== '1Day' && !TEMPORALIDADES[timeframe]) {
        throw boom.badRequest(`timeframe inválido: usa 1Day, ${Object.keys(TEMPORALIDADES).join(', ')}.`);
    }
    if (timeframe !== '1Day') return barrasIntradia(ticker, timeframe, query, ahora);

    let dias = DIAS_POR_DEFECTO;
    if (query.dias !== undefined && query.dias !== '') {
        dias = Number(query.dias);
        if (!Number.isInteger(dias) || dias < 20 || dias > DIAS_MAX) {
            throw boom.badRequest(`dias debe ser un entero entre 20 y ${DIAS_MAX} (días hábiles).`);
        }
    }

    // ~1.45 días de calendario por día hábil (fines de semana y feriados) + margen
    // dias de calendario = días hábiles × 1.45 + 10. Por qué 1.45: 365 días naturales / 252 hábiles ≈ 1.45; +10 de margen por feriados.
    //   Ej. 200 hábiles → 200 × 1.45 + 10 = 300 días hacia atrás.
    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe: '1Day', limit: dias, dias: Math.ceil(dias * 1.45) + 10, feed: 'iex',
    });
    const lista = limpiar(barras, ticker);
    if (!lista.length) throw boom.notFound(`El broker no tiene barras diarias de ${ticker}: revisa que el ticker exista.`);

    return {
        ticker,
        broker: nombreBroker('alpaca'),
        temporalidad: '1 día',
        timeframe: '1Day',
        intradia: false,
        total: lista.length,
        ultima_barra: lista[lista.length - 1].t,
        barras: lista,
    };
};
