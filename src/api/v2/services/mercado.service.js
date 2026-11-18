// GET /mercado/barras?ticker=TSLA&dias=200: velas diarias (OHLCV) de una empresa para la gráfica de la PWA.
// Las pide al broker de la petición (x-broker; sin cabecera, Alpaca con feed IEX) y las regresa ordenadas de la más
// vieja a la más nueva: [{ t, o, h, l, c, v }].
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker, nombreBroker } from './brokers/index.js'; // respaldo de Alpaca si el broker no da velas

export const DIAS_POR_DEFECTO = 200;
export const DIAS_MAX = 500;

export const obtenerBarras = async (query = {}) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=TSLA).');
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');

    let dias = DIAS_POR_DEFECTO;
    if (query.dias !== undefined && query.dias !== '') {
        dias = Number(query.dias);
        if (!Number.isInteger(dias) || dias < 20 || dias > DIAS_MAX) {
            throw boom.badRequest(`dias debe ser un entero entre 20 y ${DIAS_MAX} (días hábiles).`);
        }
    }

    // ~1.45 días de calendario por día hábil (fines de semana y feriados) + margen
    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe: '1Day', limit: dias, dias: Math.ceil(dias * 1.45) + 10, feed: 'iex',
    });
    const lista = (barras?.[ticker] ?? [])
        .map((b) => ({ t: b.t, o: Number(b.o), h: Number(b.h), l: Number(b.l), c: Number(b.c), v: Number(b.v) }))
        .filter((b) => [b.o, b.h, b.l, b.c].every(Number.isFinite))
        .sort((a, b) => String(a.t).localeCompare(String(b.t)));
    if (!lista.length) throw boom.notFound(`El broker no tiene barras diarias de ${ticker}: revisa que el ticker exista.`);

    return {
        ticker,
        broker: nombreBroker('alpaca'),
        temporalidad: '1 día',
        total: lista.length,
        ultima_barra: lista[lista.length - 1].t,
        barras: lista,
    };
};
