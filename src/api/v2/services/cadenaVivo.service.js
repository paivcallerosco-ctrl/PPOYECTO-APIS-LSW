// =====================================================================================================
// ARCHIVO: services/cadenaVivo.service.js  →  CADENA DE OPCIONES EN VIVO
// QUÉ HACE: trae del broker todos los contratos de un ticker (bid, ask, IV, griegas) y, al lado, calcula
//   lo mismo con NUESTRO motor (F0 = Black-Scholes + IV por Newton-Raphson) para comparar.
// POR QUÉ: si nuestro cálculo y el del broker se parecen, sabemos que el motor está bien.
// =====================================================================================================
// Cadena de opciones EN VIVO del broker (hoy Alpaca), con griegas e IV del broker y la valuación del motor F0
// para comparar. Antes vivía dentro de controllers/ratioSpread.controller.js (getCadena); se movió aquí porque la
// usan todas las estrategias (PMCC, Wheel, Gamma, Ratio) para escoger contratos, no solo el Ratio Spread.
// Ruta: GET /cadenas-opciones/:ticker/vivo (la vieja /estrategias/ratio-spread/cadena/:ticker se quitó).
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker, nombreBroker } from './brokers/index.js'; // cadena completa (precio teórico si falta cotización)
import { precioBS, griegas } from '../quant/valuar.js';
import { ivNewtonRaphson } from '../quant/iv.js';
import { leerOCC } from '../utils/occ.js';

// MS_POR_ANIO = 365 × 24 × 60 × 60 × 1000 = 31,536,000,000 ms. Sirve para pasar "días que faltan" a años (T).
const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
// TASA = 0.05 = 5 % anual libre de riesgo [Equipo]: aproximación a la tasa de los bonos del Tesoro de EE.UU. a corto plazo.
const TASA = 0.05; // misma tasa fija que usaba getCadena para el F0

// ticker: letras y punto (BRK.B), hasta 10
const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;

export const obtenerCadenaVivo = async (ticker, query = {}) => {
    if (!ticker) throw boom.badRequest('ticker es obligatorio.');
    if (!TICKER_VALIDO.test(String(ticker))) throw boom.badRequest(`ticker inválido: ${ticker}`);

    const broker = getBroker(query.broker || 'alpaca');
    const brokerNombre = nombreBroker(query.broker || 'alpaca'); // la cabecera x-broker gana
    const { vencimiento, tipo } = query;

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

        // prima = punto medio = (ask + bid) / 2. Ej. bid 2.00 y ask 2.20 → 2.10. Si no hay cotización, el último precio negociado.
        const prima = snap?.latestQuote
            ? (Number(snap.latestQuote.ap) + Number(snap.latestQuote.bp)) / 2
            : (snap?.latestTrade?.p ?? null);
        const g = snap?.greeks ?? {};
        const ivAlpaca = snap?.impliedVolatility != null ? Number(snap.impliedVolatility) : null;

        let f0 = null;
        if (spot != null && prima != null && ivAlpaca != null) {
            // T (años al vencimiento) = (fecha de vencimiento − hoy) en ms / MS_POR_ANIO. Ej. 30 días → 30/365 = 0.0822.
            const T = (new Date(meta.fecha_vencimiento).getTime() - hoy) / MS_POR_ANIO;
            if (T > 0) {
                // [Black-Scholes] griegas con: tipo, S = spot, K = strike, T, r = 5 %, σ = IV del broker, q = 0 (sin dividendo).
                const gF0 = griegas(meta.tipo, spot, meta.strike, T, TASA, ivAlpaca, 0);
                let ivF0 = null;
                // [Newton-Raphson] despejamos la IV a partir de la prima del mercado (ver quant/iv.js).
                try { ivF0 = ivNewtonRaphson(meta.tipo, prima, spot, meta.strike, T, TASA, 0).iv; } catch { /* noop */ }
                f0 = {
                    T: Number(T.toFixed(6)),
                    precio_black_scholes: Number(precioBS(meta.tipo, spot, meta.strike, T, TASA, ivAlpaca, 0).toFixed(6)),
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
            // diferencias = valor del broker − valor nuestro (cerca de 0 = coinciden).
            diferencias: f0 && ivAlpaca != null
                ? {
                    iv: f0.iv != null ? Number((ivAlpaca - f0.iv).toFixed(6)) : null,
                    delta: g.delta != null ? Number((g.delta - f0.delta).toFixed(6)) : null,
                }
                : null,
        });
    }

    return {
        ticker: String(ticker).toUpperCase(),
        broker: brokerNombre,
        precio_spot: spot,
        total: contratos.length,
        contratos,
    };
};
