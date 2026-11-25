// =====================================================================================================
// ARCHIVO: services/volatilidad.service.js  →  IV REAL, HISTORIAL E IV RANK
// QUÉ HACE: calcula la IV "en el dinero" de hoy, la guarda en Mongo (una por día) y con 20+ días de historia da IV Rank.
// POR QUÉ: la IV sola no dice si es "alta" o "baja"; hay que compararla con su propio pasado (IV Rank).
// =====================================================================================================
// IV real en el dinero de una acción + historial diario en Mongo + IV Rank cuando ya hay historia suficiente.
// IV: vencimiento mensual (tercer viernes) más cercano a 30 días, los 2 strikes más cercanos al precio, calls y puts,
// promedio de la IV que reporta Alpaca (se ignoran IV vacías, 0 o mayores a 300%).
// Cada consulta guarda la IV del día (un registro por ticker y día: si ya existe se actualiza, no se duplica).
// IV Rank = (IV hoy − mínima) / (máxima − mínima) × 100 y percentil = % de días con IV menor a la de hoy,
// sobre el último año, SOLO con 20 días o más de historia (antes regresa null: no se inventa).
import boom from '@hapi/boom';
import mongoose from 'mongoose';
import IvHistorial from '../models/IvHistorial.js';
import { getBroker } from './brokers/index.js';
import { tercerViernes } from './calendario.service.js';

const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
// DIA = 86,400,000 ms. MIN_DIAS_RANK = 20 [Equipo]: con menos de ~1 mes bursátil de historia, el rango no significa nada.
const DIA = 86400000;
export const MIN_DIAS_RANK = 20;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);
const iso = (d) => d.toISOString().slice(0, 10);

const validarTicker = (valor) => {
    const ticker = String(valor ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=WMT).');
    if (!TICKER_VALIDO.test(ticker)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    return ticker;
};

/** Vencimientos mensuales con al menos 14 días, ordenados por cercanía a 30 días. */
// mensualesCercanos30: de los próximos 4 vencimientos mensuales (3.er viernes) quita los de menos de 14 días
//   (muy cerca del vencimiento la IV se distorsiona) y ordena por |días − 30|. 30 días = el estándar del VIX.
export const mensualesCercanos30 = (ahora = new Date()) => {
    const out = [];
    for (let k = 0; k < 4; k++) {
        const anio = ahora.getUTCFullYear() + Math.floor((ahora.getUTCMonth() + k) / 12);
        const f = tercerViernes(anio, (ahora.getUTCMonth() + k) % 12);
        const dte = (Date.parse(`${f}T00:00:00Z`) - ahora.getTime()) / DIA;
        if (dte >= 14) out.push({ f, dte });
    }
    return out.sort((a, b) => Math.abs(a.dte - 30) - Math.abs(b.dte - 30)).map((x) => x.f);
};

/** Cálculo puro de la IV en el dinero. contratos = [{ tipo, strike, bid, ask, iv }]. null si no hay IV válidas. */
// ivEnElDinero: toma los 2 strikes más cercanos al precio (calls y puts) y promedia su IV.
//   Se ignoran IV ≤ 0 o ≥ 3 (300 %): son datos rotos.
//   spread relativo = (ask − bid) / punto medio, promedio. Ej. bid 2.00, ask 2.10 → 0.10 / 2.05 = 4.9 %.
export const ivEnElDinero = (contratos, spot) => {
    const validos = (contratos ?? []).filter((c) => c.iv != null && c.iv > 0 && c.iv < 3);
    if (!validos.length || !(spot > 0)) return null;
    const strikes = [...new Set(validos.map((c) => c.strike))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot)).slice(0, 2);
    const atm = validos.filter((c) => strikes.includes(c.strike));
    const conPrecio = atm.filter((c) => c.bid > 0 && c.ask >= c.bid);
    return {
        iv: atm.reduce((s, c) => s + c.iv, 0) / atm.length,
        contratos: atm.length,
        strikes,
        spread: conPrecio.length ? conPrecio.reduce((s, c) => s + (c.ask - c.bid) / ((c.ask + c.bid) / 2), 0) / conPrecio.length : null,
    };
};

/** IV Rank y percentil con la historia (sin contar el día de hoy). null si hay menos de MIN_DIAS_RANK días. */
// calcularIvRank:
//   IV Rank = (IV hoy − mínima del año) / (máxima − mínima) × 100.   Ej. mín 20 %, máx 40 %, hoy 25 % → 25 %.
//   Percentil = % de días del año con IV MENOR a la de hoy.            Ej. 60 de 200 días → 30 %.
//   × 1000 / 10 = redondear a 1 decimal. Si máx = mín se regresa 50 (justo en medio).
export const calcularIvRank = (historia, actual) => {
    const vals = (historia ?? []).filter((v) => Number.isFinite(v));
    if (vals.length < MIN_DIAS_RANK || !Number.isFinite(actual)) return { iv_rank: null, iv_percentil: null };
    const min = Math.min(...vals, actual);
    const max = Math.max(...vals, actual);
    return {
        iv_rank: max > min ? Math.round(((actual - min) / (max - min)) * 1000) / 10 : 50,
        iv_percentil: Math.round((vals.filter((v) => v < actual).length / vals.length) * 1000) / 10,
    };
};

const mongoListo = () => mongoose.connection.readyState === 1;

/** Guarda la IV del día (idempotente por ticker + fecha). */
// registrarDia: updateOne con upsert = si ya hay registro de ese ticker y día lo actualiza; si no, lo crea (nunca duplica).
export const registrarDia = async ({ ticker, fecha, iv, vencimiento, contratos }) => {
    if (!mongoListo()) return false;
    await IvHistorial.updateOne({ ticker, fecha }, { $set: { iv, vencimiento, contratos } }, { upsert: true });
    return true;
};

// historiaDe: las IV guardadas del último año (365 días), sin contar hoy.
const historiaDe = async (ticker, hoy) => {
    if (!mongoListo()) return [];
    const desde = iso(new Date(Date.parse(`${hoy}T00:00:00Z`) - 365 * DIA));
    const filas = await IvHistorial.find({ ticker, fecha: { $gte: desde, $lt: hoy } }).select('iv -_id').lean();
    return filas.map((f) => f.iv);
};

/** IV real de hoy desde la cadena de Alpaca. */
const ivDeHoy = async (ticker, ahora) => {
    const broker = getBroker('alpaca');
    // Si Alpaca falla al dar el precio se deja pasar su error real (antes se escondía como "no regresó el precio")
    const spots = await broker.obtenerSpot([ticker]);
    const spot = spots?.[ticker] ?? null;
    if (spot == null) throw boom.badGateway(`Alpaca no regresó el precio de ${ticker}.`);
    for (const vencimiento of mensualesCercanos30(ahora).slice(0, 2)) {
        const crudo = await broker.obtenerCadena(ticker, { vencimiento });
        const contratos = Object.entries(crudo?.snapshots ?? {}).map(([occ, s]) => {
            // Del símbolo OCC se saca C/P y el strike: los últimos 8 dígitos son el strike × 1000 (ej. 00250000 → 250.000).
            const m = /([CP])(\d{8})$/.exec(occ);
            return m ? { tipo: m[1] === 'C' ? 'CALL' : 'PUT', strike: Number(m[2]) / 1000, bid: Number(s?.latestQuote?.bp) || 0, ask: Number(s?.latestQuote?.ap) || 0, iv: s?.impliedVolatility != null ? Number(s.impliedVolatility) : null } : null;
        }).filter(Boolean);
        const r = ivEnElDinero(contratos, spot);
        if (r) return { ...r, vencimiento, spot };
    }
    return null;
};

// GET /volatilidad?ticker=WMT  → IV de hoy (y la registra) + IV Rank si ya hay historia
export const obtenerVolatilidad = async (query = {}, ahora = new Date()) => {
    const ticker = validarTicker(query.ticker);
    const hoy = iso(ahora);
    const r = await ivDeHoy(ticker, ahora);
    if (!r) throw boom.notFound(`Alpaca no tiene cotizaciones con IV para ${ticker} en los próximos vencimientos mensuales.`);
    const registrado = await registrarDia({ ticker, fecha: hoy, iv: r4(r.iv), vencimiento: r.vencimiento, contratos: r.contratos }).catch(() => false);
    const historia = await historiaDe(ticker, hoy).catch(() => []);
    return {
        ticker, fecha: hoy, precio: r.spot,
        iv: r4(r.iv), vencimiento: r.vencimiento, contratos: r.contratos, strikes: r.strikes, spread: r4(r.spread),
        dias_historia: historia.length,
        ...calcularIvRank(historia, r.iv),
        minimo_dias_rank: MIN_DIAS_RANK,
        registrado,
    };
};

// GET /volatilidad/iv-rank?ticker=WMT  → solo lee el historial guardado (no llama a Alpaca)
export const obtenerIvRank = async (query = {}, ahora = new Date()) => {
    const ticker = validarTicker(query.ticker);
    if (!mongoListo()) throw boom.serverUnavailable('La base de datos no está conectada: no hay historial de IV.');
    const hoy = iso(ahora);
    const ultimo = await IvHistorial.findOne({ ticker }).sort({ fecha: -1 }).lean();
    if (!ultimo) return { ticker, dias_historia: 0, iv: null, iv_rank: null, iv_percentil: null, minimo_dias_rank: MIN_DIAS_RANK };
    const historia = await historiaDe(ticker, ultimo.fecha <= hoy ? ultimo.fecha : hoy);
    return { ticker, fecha: ultimo.fecha, iv: ultimo.iv, dias_historia: historia.length, ...calcularIvRank(historia, ultimo.iv), minimo_dias_rank: MIN_DIAS_RANK };
};

// POST /volatilidad/registrar { tickers: ['WMT','AAPL'] }  → registra la IV de hoy de varias empresas (pide token)
// registrarVarios: para correr una vez al día con hasta 50 tickers; si uno falla, sigue con los demás.
export const registrarVarios = async (body = {}, ahora = new Date()) => {
    const lista = Array.isArray(body.tickers) ? body.tickers : [];
    if (!lista.length || lista.length > 50) throw boom.badRequest('tickers debe ser una lista de 1 a 50 empresas.');
    const tickers = [...new Set(lista.map(validarTicker))];
    if (!mongoListo()) throw boom.serverUnavailable('La base de datos no está conectada: no se puede guardar el historial de IV.');
    const resultados = [];
    for (const ticker of tickers) {
        try {
            const r = await obtenerVolatilidad({ ticker }, ahora);
            resultados.push({ ticker, iv: r.iv, registrado: r.registrado });
        } catch (error) {
            resultados.push({ ticker, error: error.isBoom ? error.output.payload.message : 'Error al consultar Alpaca.' });
        }
    }
    return { fecha: iso(ahora), resultados };
};
