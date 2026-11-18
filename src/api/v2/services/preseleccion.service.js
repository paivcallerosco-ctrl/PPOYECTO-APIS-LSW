// Fase 5.3 — Preselección Top N acciones.
// CRITERIO PROVISIONAL: momentum (5d + 20d), liquidez (volumen dólar 20d) y
// volatilidad (ATR% 20d), combinados por rango percentil con pesos fijos.
// CONFIRMAR CON IVAN antes de fijar este criterio en producción.
// El universo se puede sobrescribir con la etiqueta "sp500_universo" (array de tickers).
import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import Etiqueta from '../models/Etiqueta.js';
import { SP500_FALLBACK } from '../utils/sp500.js';

const TOP_DEFAULT = 5;
const TOP_MAX = 20;
const UNIVERSO_MAX = 200;

const CRITERIOS = {
    momentum:    { r5: 0.50, r20: 0.50, rvol: 0.00, ratr: 0.00 },
    liquidity:   { r5: 0.00, r20: 0.00, rvol: 1.00, ratr: 0.00 },
    volatility:  { r5: 0.00, r20: 0.00, rvol: 0.00, ratr: 1.00 },
    mixed:       { r5: 0.30, r20: 0.30, rvol: 0.20, ratr: 0.20 },
};

const NOTAS = {
    momentum: 'Momentum (retornos 5d y 20d). Provisional, confirmar con Ivan.',
    liquidity: 'Liquidez (volumen dólar 20d). Provisional, confirmar con Ivan.',
    volatility: 'Volatilidad (ATR% 20d). Provisional, confirmar con Ivan.',
    mixed: 'Mixto (momentum 60%, liquidez 20%, volatilidad 20%). Provisional, confirmar con Ivan.',
};

const cargarUniverso = async (limite) => {
    try {
        const etiqueta = await Etiqueta.findOne({ clave: 'sp500_universo' }).lean();
        if (etiqueta && Array.isArray(etiqueta.valor) && etiqueta.valor.length > 0) {
            return etiqueta.valor.slice(0, limite).map((t) => String(t).trim().toUpperCase());
        }
    } catch { /* fallback */ }
    return SP500_FALLBACK.slice(0, limite);
};

const calcularMetricas = (ticker, bars, spot) => {
    if (!Array.isArray(bars) || bars.length < 21 || !Number.isFinite(spot)) return null;
    const closes = bars.map((b) => b.c).filter(Number.isFinite);
    const volumes = bars.map((b) => b.v).filter(Number.isFinite);
    if (closes.length < 21 || volumes.length < 21) return null;

    const ultimo = closes[closes.length - 1];
    const hace5 = closes[closes.length - 6];
    const hace20 = closes[closes.length - 21];

    const ret5 = (ultimo - hace5) / hace5;
    const ret20 = (ultimo - hace20) / hace20;
    const volProm = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const volDolar = volProm * spot;

    const trs = [];
    for (let i = 1; i < bars.length; i++) {
        const prevC = bars[i - 1].c;
        const { h, l, c } = bars[i];
        trs.push(Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC)));
    }
    const atr = trs.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, trs.length);
    const atrPct = atr / ultimo;

    return {
        ticker,
        spot: Number(spot.toFixed(4)),
        retorno_5d: Number(ret5.toFixed(6)),
        retorno_20d: Number(ret20.toFixed(6)),
        volumen_promedio_20d: Math.round(volProm),
        volumen_dolar_20d: Math.round(volDolar),
        atr_pct: Number(atrPct.toFixed(6)),
    };
};

const percentileRank = (arr, key, desc = true) => {
    const sorted = [...arr].sort((a, b) => (desc ? b[key] - a[key] : a[key] - b[key]));
    const map = new Map();
    const n = sorted.length;
    sorted.forEach((item, i) => map.set(item.ticker, n === 1 ? 1 : 1 - i / (n - 1)));
    return map;
};

const puntuar = (candidatos, criterio) => {
    const w = CRITERIOS[criterio] || CRITERIOS.mixed;
    const r5 = percentileRank(candidatos, 'retorno_5d');
    const r20 = percentileRank(candidatos, 'retorno_20d');
    const rvol = percentileRank(candidatos, 'volumen_dolar_20d');
    const ratr = percentileRank(candidatos, 'atr_pct');
    return candidatos.map((c) => ({
        ...c,
        score: Number((
            (r5.get(c.ticker) || 0) * w.r5 +
            (r20.get(c.ticker) || 0) * w.r20 +
            (rvol.get(c.ticker) || 0) * w.rvol +
            (ratr.get(c.ticker) || 0) * w.ratr
        ).toFixed(4)),
    }));
};

export const preseleccion = async (query = {}) => {
    const criterio = String(query.criterio || 'mixed').trim().toLowerCase();
    if (!CRITERIOS[criterio]) {
        throw boom.badRequest(`criterio debe ser uno de: ${Object.keys(CRITERIOS).join(', ')}.`);
    }
    const top = Math.min(Math.max(Number(query.top) || TOP_DEFAULT, 1), TOP_MAX);
    const limiteUniverso = Math.min(Math.max(Number(query.limite_universo) || 30, 5), UNIVERSO_MAX);
    const broker = query.broker || 'alpaca';

    const universo = await cargarUniverso(limiteUniverso);
    if (universo.length === 0) throw boom.badRequest('No hay universo configurado.');

    const brokerAdapter = getBroker(broker);

    // Datos: spots en batch + bars (5d/20d)
    const [spots, barsMap] = await Promise.all([
        brokerAdapter.obtenerSpot(universo).catch(() => ({})),
        brokerAdapter.obtenerBars({ symbols: universo, timeframe: '1Day', limit: 25, feed: 'iex' }).catch(() => ({})),
    ]);

    const candidatos = universo
        .map((t) => calcularMetricas(t, barsMap[t], spots[t]))
        .filter(Boolean);

    if (candidatos.length === 0) {
        throw boom.badRequest('No hay datos suficientes para calcular métricas. Verifica que el broker tenga acceso a datos históricos.');
    }

    const conScore = puntuar(candidatos, criterio);
    conScore.sort((a, b) => b.score - a.score);

    return {
        criterio,
        fuente: broker,
        universo: universo.length,
        con_datos: candidatos.length,
        top,
        nota: NOTAS[criterio],
        candidatos: conScore.slice(0, top).map((c, i) => ({ rank: i + 1, ...c })),
    };
};
