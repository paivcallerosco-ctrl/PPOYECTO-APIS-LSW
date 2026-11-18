// Fase 5.2 — Recomendación de símbolo OCC óptimo dado ticker, tipo y delta objetivo.
import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import { precioBS, griegas } from '../quant/valuar.js';
import { leerOCC } from '../utils/occ.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};
const deltaDe = (c) => {
    const d = c.greeks?.delta;
    return d == null ? null : Math.abs(Number(d));
};

export const recomendar = async (body = {}) => {
    const ticker = String(body.ticker || '').trim().toUpperCase();
    if (!/^[A-Z0-9.\-]{1,10}$/.test(ticker)) throw boom.badRequest('ticker es obligatorio y válido.');

    const tipo = String(body.tipo || 'CALL').trim().toUpperCase();
    if (!['CALL', 'PUT'].includes(tipo)) throw boom.badRequest('tipo debe ser CALL o PUT.');

    const deltaObjetivo = Number(body.delta_objetivo);
    if (!(deltaObjetivo > 0 && deltaObjetivo <= 1)) {
        throw boom.badRequest('delta_objetivo debe estar entre 0 y 1 (ej. 0.30).');
    }

    const broker = body.broker || 'alpaca';
    const brokerAdapter = getBroker(broker);

    // 1) Cadena de Alpaca
    const crudo = await brokerAdapter.obtenerCadena(ticker, {
        vencimiento: body.vencimiento, tipo,
    });
    const snapshots = crudo?.snapshots ?? crudo ?? {};

    // 2) Filtrar y quedarnos con el delta más cercano al objetivo
    const candidatos = [];
    for (const [occ, snap] of Object.entries(snapshots)) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        if (meta.tipo !== tipo) continue;
        if (body.vencimiento && meta.fecha_vencimiento !== body.vencimiento) continue;
        const d = deltaDe(snap);
        if (d == null) continue;
        candidatos.push({ occ, meta, snap, delta: d });
    }
    if (candidatos.length === 0) {
        throw boom.notFound('No hay contratos con delta disponible para ese ticker/vencimiento.');
    }
    candidatos.sort((a, b) => Math.abs(a.delta - deltaObjetivo) - Math.abs(b.delta - deltaObjetivo));
    const elegido = candidatos[0];

    // 3) Spot
    const spots = await brokerAdapter.obtenerSpot([ticker]);
    const spot = spots[ticker];
    if (!spot) throw boom.badRequest('No se pudo obtener el precio spot del subyacente.');

    // 4) Valuación BS
    const T = calcularT(elegido.meta.fecha_vencimiento);
    if (!(T > 0)) throw boom.badRequest('El vencimiento elegido no es futuro.');

    const r = Number(body.tasa_libre_riesgo ?? 0.05);
    const q = Number(body.dividendos ?? 0);
    const sigma = Number(elegido.snap.impliedVolatility);
    if (!(sigma > 0)) throw boom.badRequest('El contrato elegido no tiene IV disponible.');

    const g = griegas(tipo, spot, elegido.meta.strike, T, r, sigma, q);
    const precioTeorico = precioBS(tipo, spot, elegido.meta.strike, T, r, sigma, q);

    return {
        ticker, tipo,
        delta_objetivo: deltaObjetivo,
        vencimiento: elegido.meta.fecha_vencimiento,
        occ: elegido.occ,
        strike: elegido.meta.strike,
        bid: elegido.snap?.latestQuote?.bp ?? null,
        ask: elegido.snap?.latestQuote?.ap ?? null,
        prima: elegido.snap?.latestTrade?.p ?? null,
        delta_alpaca: Number(elegido.snap.greeks.delta),
        iv: sigma,
        valuacion_bs: {
            precio_teorico: Number(precioTeorico.toFixed(6)),
            delta: Number(g.delta.toFixed(6)),
            gamma: Number(g.gamma.toFixed(6)),
            theta: Number(g.theta.toFixed(6)),
            vega: Number(g.vega.toFixed(6)),
            rho: Number(g.rho.toFixed(6)),
            T: Number(T.toFixed(6)),
            volatilidad_usada: sigma,
        },
    };
};
