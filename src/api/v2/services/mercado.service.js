// =====================================================================================================
// ARCHIVO: services/mercado.service.js  →  VELAS DIARIAS PARA LA GRÁFICA
// QUÉ HACE: pide al broker las velas OHLCV (o = apertura, h = máximo, l = mínimo, c = cierre, v = volumen)
//   y las regresa ordenadas de la más vieja a la más nueva.
// =====================================================================================================
// GET /mercado/barras?ticker=TSLA&dias=200: velas diarias (OHLCV) de una empresa para la gráfica de la PWA.
// Las pide al broker de la petición (x-broker; sin cabecera, Alpaca con feed IEX) y las regresa ordenadas de la más
// vieja a la más nueva: [{ t, o, h, l, c, v }].
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker, nombreBroker } from './brokers/index.js'; // respaldo de Alpaca si el broker no da velas

// 200 velas por defecto ≈ 9.5 meses bursátiles (252 hábiles = 1 año) [Equipo]: suficiente para ver la tendencia; máximo 500 (≈ 2 años).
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
    // dias de calendario = días hábiles × 1.45 + 10. Por qué 1.45: 365 días naturales / 252 hábiles ≈ 1.45; +10 de margen por feriados.
    //   Ej. 200 hábiles → 200 × 1.45 + 10 = 300 días hacia atrás.
    const barras = await getBroker('alpaca').obtenerBars({
        symbols: [ticker], timeframe: '1Day', limit: dias, dias: Math.ceil(dias * 1.45) + 10, feed: 'iex',
    });
    const lista = (barras?.[ticker] ?? [])
        .map((b) => ({ t: b.t, o: Number(b.o), h: Number(b.h), l: Number(b.l), c: Number(b.c), v: Number(b.v) }))
        // Se descartan velas con algún precio que no sea número.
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
