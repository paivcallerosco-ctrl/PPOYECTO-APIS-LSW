import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';
import * as RatioSpreadServices from '../services/ratioSpread.service.js';
import { getBroker } from '../services/brokers/index.js';
import { precioBS, griegas } from '../quant/valuar.js';
import { ivNewtonRaphson } from '../quant/iv.js';
import { leerOCC } from '../utils/occ.js';
import * as SugerirService from '../services/sugerirStrikes.service.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

// POST /estrategias/ratio-spread/analizar
export const analizar = async (req, res, next) => {
    try {
        const analisis = RatioSpreadServices.analizar(req.body);
        res.status(200).json(OK('Análisis calculado.', analisis));
    } catch (error) {
        next(error);
    }
};

// GET /estrategias/ratio-spread/cadena/:ticker?broker=&vencimiento=&tipo=
// Devuelve la cadena del broker con griegas e IV de Alpaca + valuación F0 para comparar.
export const getCadena = async (req, res, next) => {
    try {
        const { ticker } = req.params;
        if (!ticker) throw boom.badRequest('ticker es obligatorio.');

        const brokerNombre = req.query.broker || 'alpaca';
        const broker = getBroker(brokerNombre);
        const { vencimiento, tipo } = req.query;

        const crudo = await broker.obtenerCadena(ticker, { vencimiento, tipo });
        const snapshots = crudo?.snapshots ?? crudo ?? {};

        // Spot (opcional, para el F0)
        let spot = null;
        try {
            const spots = await broker.obtenerSpot([ticker]);
            spot = spots[String(ticker).toUpperCase()] ?? null;
        } catch { /* Alpaca Data puede fallar; seguimos sin spot */ }

        const hoy = Date.now();
        const contratos = [];
        for (const [occ, snap] of Object.entries(snapshots)) {
            let meta;
            try { meta = leerOCC(occ); } catch { continue; }

            const prima = snap?.latestQuote
                ? (Number(snap.latestQuote.ap) + Number(snap.latestQuote.bp)) / 2
                : (snap?.latestTrade?.p ?? null);
            const g = snap?.greeks ?? {};
            const ivAlpaca = snap?.impliedVolatility != null ? Number(snap.impliedVolatility) : null;

            let f0 = null;
            if (spot != null && prima != null && ivAlpaca != null) {
                const T = (new Date(meta.fecha_vencimiento).getTime() - hoy) / MS_POR_ANIO;
                if (T > 0) {
                    const gF0 = griegas(meta.tipo, spot, meta.strike, T, 0.05, ivAlpaca, 0);
                    let ivF0 = null;
                    try { ivF0 = ivNewtonRaphson(meta.tipo, prima, spot, meta.strike, T, 0.05, 0).iv; } catch { /* noop */ }
                    f0 = {
                        T: Number(T.toFixed(6)),
                        precio_black_scholes: Number(precioBS(meta.tipo, spot, meta.strike, T, 0.05, ivAlpaca, 0).toFixed(6)),
                        delta: gF0.delta,
                        iv: ivF0,
                    };
                }
            }

            contratos.push({
                occ,
                ...meta,
                bid: snap?.latestQuote?.bp ?? null,
                ask: snap?.latestQuote?.ap ?? null,
                prima,
                volumen: snap?.dailyBar?.v ?? null,
                alpaca: {
                    iv: ivAlpaca,
                    delta: g.delta ?? null,
                    gamma: g.gamma ?? null,
                    theta: g.theta ?? null,
                    vega: g.vega ?? null,
                    rho: g.rho ?? null,
                },
                f0,
                diferencias: f0 && ivAlpaca != null
                    ? {
                        iv: f0.iv != null ? Number((ivAlpaca - f0.iv).toFixed(6)) : null,
                        delta: g.delta != null ? Number((g.delta - f0.delta).toFixed(6)) : null,
                    }
                    : null,
            });
        }

        res.status(200).json(OK('Cadena obtenida del broker.', {
            ticker: String(ticker).toUpperCase(),
            broker: brokerNombre,
            precio_spot: spot,
            total: contratos.length,
            contratos,
        }));
    } catch (error) {
        next(error);
    }
};

// POST /estrategias/ratio-spread/sugerir
export const sugerir = async (req, res, next) => {
    try {
        const resultado = await SugerirService.sugerir(req.body);
        res.status(200).json(OK('Candidatos sugeridos.', resultado));
    } catch (error) {
        next(error);
    }
};
