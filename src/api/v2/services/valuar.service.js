// =====================================================================================================
// ARCHIVO: services/valuar.service.js  →  VALUAR UNA OPCIÓN (BLACK-SCHOLES + BINOMIAL)
// QUÉ HACE: con S, K, T, r, σ y q calcula el precio teórico con [Black-Scholes] y con el árbol [Binomial CRR],
//   más las griegas; guarda el detalle en Mongo y un resumen en Supabase (resultados_valuacion).
// POR QUÉ DOS MODELOS: Black-Scholes es exacto para opciones europeas; el binomial también sirve para americanas
//   (que se pueden ejercer antes). Si los dos se parecen, el cálculo está bien.
// =====================================================================================================
import boom from '@hapi/boom';
import Valuacion from '../models/Valuacion.js';
import { precioBS, griegas, precioBinomial } from '../quant/valuar.js';
import resultadosService from './resultadosValuacion.service.js';

const redondear = (n, d = 6) => (Number.isFinite(n) ? Number(n.toFixed(d)) : n);
// MS_POR_ANIO = 365 × 24 × 60 × 60 × 1000 (para pasar fechas a años).
const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

// Valida y normaliza las entradas
// VARIABLES: S = precio del subyacente, K = strike, r = tasa libre de riesgo, q = dividendos (0 si no mandan),
//   pasos = ramas del árbol (200 por defecto, entre 10 y 2000), americana = true si se puede ejercer antes, T = años.
const prepararEntradas = (body = {}) => {
    const tipo = String(body.tipo || '').toUpperCase();
    if (!['CALL', 'PUT'].includes(tipo)) {
        throw boom.badRequest('tipo debe ser CALL o PUT.');
    }

    const S = Number(body.precio_subyacente);
    const K = Number(body.strike);
    const r = Number(body.tasa_libre_riesgo);
    const q = body.dividendos === undefined ? 0 : Number(body.dividendos);
    const pasos = body.pasos === undefined ? 200 : Number(body.pasos);
    const americana = body.americana === true;

    if (!(S > 0)) throw boom.badRequest('precio_subyacente debe ser un número mayor a 0.');
    if (!(K > 0)) throw boom.badRequest('strike debe ser un número mayor a 0.');
    if (!Number.isFinite(r)) throw boom.badRequest('tasa_libre_riesgo debe ser numérica (ej. 0.045).');
    if (!Number.isFinite(q)) throw boom.badRequest('dividendos debe ser numérico.');
    if (!Number.isInteger(pasos) || pasos < 10 || pasos > 2000) {
        throw boom.badRequest('pasos debe ser un entero entre 10 y 2000.');
    }

    // Tiempo a vencimiento: en años (T) o a partir de fecha_vencimiento
    let T = body.T !== undefined ? Number(body.T) : NaN;
    let fechaVenc;
    if (!Number.isFinite(T) && body.fecha_vencimiento) {
        fechaVenc = new Date(body.fecha_vencimiento);
        if (isNaN(fechaVenc)) throw boom.badRequest('fecha_vencimiento no es una fecha válida.');
        T = (fechaVenc.getTime() - Date.now()) / MS_POR_ANIO;
    }
    if (!(T > 0)) {
        throw boom.badRequest('Manda T (años, ej. 0.45) o una fecha_vencimiento futura.');
    }

    return { tipo, S, K, r, q, pasos, americana, T, fechaVenc, ticker: body.ticker };
};

// Guarda el resumen en resultados_valuacion (Supabase) para que la PWA lo lea: una fila por modelo.
// Si Supabase falla NO se pierde la valuación (ya está en Mongo): se responde 201 con el motivo.
// guardarResumenEnSupabase: 2 filas (una por modelo). Si Supabase falla NO se pierde nada: la valuación ya está en Mongo.
const guardarResumenEnSupabase = async (body, e, sigma, bs, bin, g) => {
    if (!e.ticker) {
        return { guardado: false, motivo: 'No se guardó en resultados_valuacion: falta el ticker.' };
    }
    try {
        const vencimiento = e.fechaVenc ?? new Date(Date.now() + e.T * MS_POR_ANIO);
        const base = {
            ticker: e.ticker,
            tipo: e.tipo,
            precio_subyacente: e.S,
            strike: e.K,
            fecha_vencimiento: vencimiento.toISOString().slice(0, 10),
            tasa_libre_riesgo: e.r,
            volatilidad: sigma,
            estrategia_id: body.estrategia_id,
            cadena_id: body.cadena_id,
        };
        const filas = await resultadosService.crearVarios([
            {
                ...base,
                modelo: 'BLACK_SCHOLES',
                precio_teorico: redondear(bs),
                delta: redondear(g.delta),
                gamma: redondear(g.gamma),
                theta: redondear(g.theta),
                vega: redondear(g.vega),
                rho: redondear(g.rho),
            },
            { ...base, modelo: 'BINOMIAL', precio_teorico: redondear(bin) },
        ]);
        return { guardado: true, filas: filas.map((f) => ({ id: f.id, modelo: f.modelo })) };
    } catch (error) {
        const motivo = error.output?.payload?.message ?? error.message;
        console.error('No se pudo guardar en resultados_valuacion:', motivo);
        return { guardado: false, motivo: `No se guardó en resultados_valuacion: ${motivo}` };
    }
};

// POST /quant/valuar -> calcula con Black-Scholes y Binomial, guarda en Mongo y resume en Supabase
export const valuar = async (body) => {
    const e = prepararEntradas(body);
    const sigma = Number(body.volatilidad);
    if (!(sigma > 0)) throw boom.badRequest('volatilidad debe ser un número mayor a 0 (ej. 0.25).');

    // bs = precio Black-Scholes; bin = precio binomial; g = griegas (delta, gamma, theta, vega, rho). diferencia = bin − bs.
    const bs = precioBS(e.tipo, e.S, e.K, e.T, e.r, sigma, e.q);
    let bin;
    try {
        bin = precioBinomial(e.tipo, e.S, e.K, e.T, e.r, sigma, e.q, e.pasos, e.americana);
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message);
        throw error;
    }
    const g = griegas(e.tipo, e.S, e.K, e.T, e.r, sigma, e.q);

    let valuacion;
    try {
        valuacion = await Valuacion.create({
            ticker: e.ticker,
            tipo: e.tipo,
            entradas: {
                precio_subyacente: e.S,
                strike: e.K,
                anios_a_vencimiento: redondear(e.T),
                fecha_vencimiento: e.fechaVenc,
                tasa_libre_riesgo: e.r,
                volatilidad: sigma,
                dividendos: e.q,
                pasos_binomial: e.pasos,
                americana: e.americana,
            },
            resultados: {
                precio_black_scholes: redondear(bs),
                precio_binomial: redondear(bin),
                diferencia: redondear(bin - bs),
                delta: redondear(g.delta),
                gamma: redondear(g.gamma),
                theta: redondear(g.theta),
                vega: redondear(g.vega),
                rho: redondear(g.rho),
            },
        });
    } catch (error) {
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }

    const resultados_valuacion = await guardarResumenEnSupabase(body, e, sigma, bs, bin, g);
    return { ...valuacion.toObject(), resultados_valuacion };
};
