import boom from '@hapi/boom';
import { precioBS, precioBinomial } from '../quant/valuar.js';
import { ivNewtonRaphson, ivBinomial, limitesPrecio } from '../quant/iv.js';
import ResultadoIV from '../models/Iv.js';

const redondear = (n, d = 6) => (Number.isFinite(n) ? Number(n.toFixed(d)) : n);
const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

// Valida y normaliza las entradas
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

// POST /quant/iv -> IV con Newton-Raphson y comparación contra Binomial
export const calcularIV = async (body) => {
    const e = prepararEntradas(body);
    const precioMercado = Number(body.precio_mercado);
    if (!(precioMercado > 0)) throw boom.badRequest('precio_mercado debe ser un número mayor a 0.');

    // Si el precio está fuera de estos límites, no existe volatilidad implícita
    const { minimo, maximo } = limitesPrecio(e.tipo, e.S, e.K, e.T, e.r, e.q);
    if (precioMercado <= minimo || precioMercado >= maximo) {
        throw boom.badRequest(
            `precio_mercado fuera de límites: debe estar entre ${redondear(minimo, 4)} y ${redondear(maximo, 4)} para que exista una volatilidad implícita.`
        );
    }

    // 1) Newton-Raphson sobre Black-Scholes
    const nr = ivNewtonRaphson(e.tipo, precioMercado, e.S, e.K, e.T, e.r, e.q);

    // 2) Comparación contra Binomial
    const precioBSconIV = precioBS(e.tipo, e.S, e.K, e.T, e.r, nr.iv, e.q);
    let precioBinConIV;
    try {
        precioBinConIV = precioBinomial(e.tipo, e.S, e.K, e.T, e.r, nr.iv, e.q, e.pasos, e.americana);
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message);
        throw error;
    }
    const ivBin = ivBinomial(e.tipo, precioMercado, e.S, e.K, e.T, e.r, e.q, e.pasos, e.americana);

    const resultado = {
        entradas: {
            tipo: e.tipo,
            precio_subyacente: e.S,
            strike: e.K,
            anios_a_vencimiento: redondear(e.T),
            tasa_libre_riesgo: e.r,
            dividendos: e.q,
            precio_mercado: precioMercado,
        },
        newton_raphson: {
            iv: redondear(nr.iv),
            iv_porcentaje: redondear(nr.iv * 100, 4),
            iteraciones: nr.iteraciones,
            convergio: nr.convergio,
            historial: nr.historial.map((h) => ({
                iteracion: h.iteracion,
                sigma: redondear(h.sigma, 8),
                error: redondear(h.error, 10),
            })),
        },
        comparacion_binomial: {
            pasos: e.pasos,
            estilo: e.americana ? 'AMERICANA' : 'EUROPEA',
            precio_black_scholes_con_iv: redondear(precioBSconIV),
            precio_binomial_con_iv: redondear(precioBinConIV),
            diferencia_precio: redondear(precioBinConIV - precioBSconIV),
            iv_binomial: redondear(ivBin),
            diferencia_iv: redondear(ivBin - nr.iv),
        },
    };

    // 3) Guardar el resultado en MongoDB (colección resultados_iv)
    try {
        await ResultadoIV.create({ ticker: e.ticker, ...resultado });
    } catch (error) {
        throw boom.internal(error);
    }

    return resultado;
};
