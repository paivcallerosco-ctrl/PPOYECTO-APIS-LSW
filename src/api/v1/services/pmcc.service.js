import boom from '@hapi/boom';
import PMCC from '../models/pmcc.js';
import { construirOCC } from '../utils/occ.js';
import { validarObjectId } from './referencias.service.js';
import { getBroker } from './brokers/index.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await PMCC.findById(id);
    if (!doc) throw boom.notFound('Posición PMCC no encontrada.');
    return doc;
};

/* ---------- Black-Scholes (CALL) ---------- */
const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const cdf = (x) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const p = pdf(x) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - p : p;
};
const bsCall = (S, K, T, r, v) => {
    if (T <= 0) return Math.max(S - K, 0);
    const sq = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + v * v / 2) * T) / (v * sq);
    return S * cdf(d1) - K * Math.exp(-r * T) * cdf(d1 - v * sq);
};
// theta por día, vega y rho por 1 punto porcentual
const griegasCall = (S, K, T, r, v) => {
    const sq = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + v * v / 2) * T) / (v * sq);
    const d2 = d1 - v * sq;
    return {
        delta: cdf(d1),
        gamma: pdf(d1) / (S * v * sq),
        theta: (-(S * pdf(d1) * v) / (2 * sq) - r * K * Math.exp(-r * T) * cdf(d2)) / 365,
        vega: (S * pdf(d1) * sq) / 100,
        rho: (K * T * Math.exp(-r * T) * cdf(d2)) / 100,
    };
};
const r4 = (x) => Number(x.toFixed(4));
const r2 = (x) => Number(x.toFixed(2));
const redondearObj = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v.toFixed(6))]));

/* ---------- Fechas ---------- */
// Respaldo si no mandan fecha: 3er viernes del mes (vencimiento mensual estándar)
const tercerViernes = (f) => {
    const primero = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1));
    const offset = (5 - primero.getUTCDay() + 7) % 7;
    return new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1 + offset + 14));
};

// Devuelve { fecha: 'YYYY-MM-DD', T } a partir de fecha exacta o de T
const resolverVencimiento = (fecha, T) => {
    if (fecha) {
        const f = new Date(fecha);
        if (Number.isNaN(f.getTime())) throw boom.badRequest(`Fecha inválida: ${fecha}`);
        return { fecha: f.toISOString().slice(0, 10), T: (f.getTime() - Date.now()) / MS_POR_ANIO };
    }
    const t = Number(T);
    const f = tercerViernes(new Date(Date.now() + t * MS_POR_ANIO));
    return { fecha: f.toISOString().slice(0, 10), T: t };
};

/* ---------- P/L al vencimiento de la pata corta, con la LEAPS aún viva ---------- */
const analisisPMCC = ({ S0, kLeaps, kShort, Tleaps, Tshort, r, vol, debito }) => {
    const Tr = Tleaps - Tshort;
    const pl = (S) => bsCall(S, kLeaps, Tr, r, vol) - Math.max(S - kShort, 0) - debito;

    let maxG = -Infinity, precioMaxG = 0, breakeven = null, prev = null;
    for (let S = S0 * 0.5; S <= S0 * 1.5; S += 0.25) {
        const v = pl(S);
        if (v > maxG) { maxG = v; precioMaxG = S; }
        if (breakeven === null && prev && prev.v < 0 && v >= 0) {
            breakeven = prev.S + (0 - prev.v) * (S - prev.S) / (v - prev.v);
        }
        prev = { S, v };
    }
    return {
        debito_neto: r4(debito),
        breakevens: breakeven === null ? null : r2(breakeven),
        max_ganancia: r2(maxG),
        precio_max_ganancia: r2(precioMaxG),
        max_perdida: r2(-debito),
    };
};

// 1. Analizar (Stateless)
export const analizar = (body) => {
    if (!body.ticker || !body.k_leaps || !body.k_short) {
        throw boom.badRequest('Se requieren ticker, k_leaps (strike largo) y k_short (strike corto).');
    }
    const S0 = Number(body.precio_subyacente);
    const r = Number(body.tasa_libre_riesgo ?? 0.05);
    const vol = Number(body.volatilidad ?? 0.30);
    const kLeaps = Number(body.k_leaps);
    const kShort = Number(body.k_short);
    if (!(S0 > 0)) throw boom.badRequest('precio_subyacente debe ser mayor que 0.');

    const vL = resolverVencimiento(body.fecha_leaps, body.T_leaps);
    const vS = resolverVencimiento(body.fecha_short, body.T_short);
    if (!(vS.T > 0)) throw boom.badRequest('El vencimiento de la pata corta ya pasó o T_short es inválido.');
    if (!(vL.T > vS.T)) throw boom.badRequest('La LEAPS debe vencer después de la pata corta.');

    // NUEVO: validación de strikes
    if (!Number.isFinite(kLeaps) || !Number.isFinite(kShort)) {
        throw boom.badRequest('k_leaps y k_short deben ser números.');
    }
    if (!(kLeaps < kShort)) {
        throw boom.badRequest('k_leaps debe ser menor que k_short.');
    }

    const armarPierna = (accion, strike, v, primaMercado) => {
        const modelo = bsCall(S0, strike, v.T, r, vol);
        const hayMercado = primaMercado !== undefined && primaMercado !== null;
        return {
            accion, tipo: 'CALL', strike, cantidad: 1,
            fecha_vencimiento: v.fecha,
            T: r4(v.T),
            volatilidad: vol,
            prima: r4(hayMercado ? Number(primaMercado) : modelo),
            prima_origen: hayMercado ? 'MERCADO' : 'MODELO',
            prima_modelo: r4(modelo),
            griegas: redondearObj(griegasCall(S0, strike, v.T, r, vol)),
        };
    };

    const piernas = [
        armarPierna('COMPRA', kLeaps, vL, body.prima_leaps),
        armarPierna('VENTA', kShort, vS, body.prima_short),
    ];

    const debito = piernas[0].prima - piernas[1].prima;

    // NUEVO: regla de CLAUDE.md (el ancho debe superar el débito)
    const ancho = kShort - kLeaps;
    if (ancho <= debito) {
        throw boom.badData(
            `Estructura inválida: el ancho entre strikes (${r2(ancho)}) debe ser mayor al débito neto (${r2(debito)}).`
        );
    }

    const analisis = analisisPMCC({ S0, kLeaps, kShort, Tleaps: vL.T, Tshort: vS.T, r, vol, debito });

    // NUEVO: ancho y margen en la respuesta
    analisis.ancho_strikes = r2(ancho);
    analisis.margen_ancho_debito = r2(ancho - debito);

    const gNeta = {};
    for (const k of Object.keys(piernas[0].griegas)) {
        gNeta[k] = Number((piernas[0].griegas[k] - piernas[1].griegas[k]).toFixed(6));
    }
    analisis.griegas_netas = gNeta;
    analisis.por_contrato = {
        debito_neto: r2(debito * 100),
        max_ganancia: r2(analisis.max_ganancia * 100),
        max_perdida: r2(analisis.max_perdida * 100),
    };

    return {
        ticker: String(body.ticker).toUpperCase(),
        k_leaps: kLeaps,
        k_short: kShort,
        piernas,
        analisis,
        avisos: [
            'Las patas tienen vencimientos distintos: el P/L al vencimiento se mide en el más cercano (' +
            `${vS.fecha}); el valor de la pata larga se estima con el modelo.`,
        ],
    };
};

// 2. Crear en BORRADOR (con OCC automático)
export const crear = async (body) => {
    const a = analizar(body);

    const doc = new PMCC({
        ticker: a.ticker,
        estado: 'BORRADOR',
        mercado: {
            precio_subyacente: Number(body.precio_subyacente),
            T_leaps: a.piernas[0].T,
            T_short: a.piernas[1].T,
            tasa_libre_riesgo: body.tasa_libre_riesgo ?? 0.05,
            volatilidad: body.volatilidad ?? 0.30,
        },
        piernas: a.piernas.map((p) => ({
            ...p,
            simbolo_occ: construirOCC({
                ticker: a.ticker,
                fecha_vencimiento: new Date(p.fecha_vencimiento),
                tipo: 'CALL',
                strike: p.strike,
            }),
        })),
        analisis: a.analisis,
    });

    return await doc.save();
};

// 3. Ejecutar en Alpaca
export const ejecutar = async (id) => {
    const doc = await cargar(id);
    if (doc.estado !== 'BORRADOR') throw boom.conflict('Solo se puede ejecutar en BORRADOR.');

    const legs = doc.piernas.map((p) => {
        if (!p.simbolo_occ) throw boom.badRequest('Las piernas requieren símbolo OCC.');
        return {
            symbol: p.simbolo_occ,
            ratio_qty: String(p.cantidad),
            side: p.accion === 'COMPRA' ? 'buy' : 'sell',
            position_intent: p.accion === 'COMPRA' ? 'buy_to_open' : 'sell_to_open',
        };
    });
 const primaCompra = doc.piernas.find((p) => p.accion === 'COMPRA')?.prima;
    const primaVenta = doc.piernas.find((p) => p.accion === 'VENTA')?.prima;
    const debito = Number(primaCompra) - Number(primaVenta);
    if (!Number.isFinite(debito) || debito <= 0) {
        throw boom.badRequest('No se pudo calcular el débito neto de la posición.');
    }
        const ordenPayload = {
        order_class: 'mleg',
        qty: '1',
        type: 'limit',
        limit_price: debito.toFixed(2),
        time_in_force: 'day',
        legs,
    };

    try {
        const broker = getBroker('alpaca');
        const respuesta = await broker.enviarOrden(ordenPayload);

        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre: 'ALPACA',
            orden_id: respuesta.id,
            estado_orden: respuesta.status,
            enviada_en: new Date(),
        };
        await doc.save();
        return { estado: doc.estado, orden_id: respuesta.id };
    } catch (error) {
        throw error; // El error (ej. mercado cerrado) se maneja en el controlador
    }
};

// 4. Seguimiento
export const seguimiento = async (id) => {
    const doc = await cargar(id);
    if (!doc.broker?.orden_id) throw boom.badRequest('No hay orden enviada.');

    const broker = getBroker('alpaca');
    const orden = await broker.consultarOrden(doc.broker.orden_id);

    if (orden.status === 'filled' && doc.estado !== 'ABIERTA') {
        doc.estado = 'ABIERTA';
        doc.broker.estado_orden = 'FILLED';
        doc.broker.precio_ejecucion = Number(orden.filled_avg_price);
        await doc.save();
    }

    return { estado: doc.estado, orden_alpaca: orden };
};