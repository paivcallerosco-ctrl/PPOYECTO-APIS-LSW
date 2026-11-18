
import boom from '@hapi/boom';
import mongoose from 'mongoose';

import Backspread from '../models/backspread.js';

import {
    analizarPosicion,
    curvaPL,
    escenarios,
    construirPiernasRatio,
} from '../quant/multipierna.js';

import {
    conMotor,
    redondear,
    formatearAnalisis,
    formatearPiernas,
} from './multipierna.service.js';

const esObjeto = (x) =>
    x !== null && typeof x === 'object' && !Array.isArray(x);

const normalizarTicker = (ticker) => {
    if (ticker === undefined || ticker === null) return undefined;

    const t = String(ticker).trim().toUpperCase();

    if (!/^[A-Z0-9.-]{1,10}$/.test(t)) {
        throw boom.badRequest('ticker no es válido.');
    }

    return t;
};

const aplicarPrimas = (piernas, primas) => {
    if (primas === undefined || primas === null) return;

    if (!esObjeto(primas)) {
        throw boom.badRequest('primas debe ser un objeto { k1, k2 }.');
    }

    [['k1', 0], ['k2', 1]].forEach(([clave, i]) => {
        const valor = primas[clave];

        if (valor === undefined || valor === null) return;

        const n = Number(valor);

        if (valor === '' || !Number.isFinite(n) || n < 0) {
            throw boom.badRequest(
                `primas.${clave} debe ser un número mayor o igual a 0.`
            );
        }

        piernas[i].prima = n;
    });
};

const validarId = (id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw boom.badRequest('El ID proporcionado no es válido.');
    }
};

const prepararDatos = (body) => {
    if (!esObjeto(body)) {
        throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
    }

    if (!esObjeto(body.primas)) {
        throw boom.badRequest('primas debe ser un objeto { k1, k2 }.');
    }

    const resultado = analizar(body);

    const primaK1 = Number(body.primas.k1);
    const primaK2 = Number(body.primas.k2);

    if (
        body.primas.k1 === undefined ||
        body.primas.k2 === undefined ||
        body.primas.k1 === '' ||
        body.primas.k2 === '' ||
        !Number.isFinite(primaK1) ||
        !Number.isFinite(primaK2) ||
        primaK1 < 0 ||
        primaK2 < 0
    ) {
        throw boom.badRequest(
            'Se requieren primas k1 y k2 válidas, mayores o iguales a 0.'
        );
    }

    return {
        ticker: resultado.ticker,
        estrategia: 'BACKSPREAD',
        tipo_opcion: resultado.tipo_opcion,

        ratio: {
            corto: 1,
            largo: 2,
        },

        k1: Number(body.k1),
        k2: Number(body.k2),

        primas: {
            k1: primaK1,
            k2: primaK2,
        },

        mercado: resultado.mercado,
    };
};

/**
 * Analiza un Backspread Call o Put 1:2.
 *
 * Call:
 *  - VENTA 1 Call K1
 *  - COMPRA 2 Calls K2
 *  - K1 < K2
 *
 * Put:
 *  - VENTA 1 Put K1
 *  - COMPRA 2 Puts K2
 *  - K1 > K2
 */
export const analizar = (body) => {
    if (!esObjeto(body)) {
        throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
    }

    if (!esObjeto(body.mercado)) {
        throw boom.badRequest('mercado debe ser un objeto.');
    }

    const ticker = normalizarTicker(body.ticker);

    const tipo = String(body.tipo ?? '').trim().toUpperCase();

    if (!['CALL', 'PUT'].includes(tipo)) {
        throw boom.badRequest('tipo debe ser CALL o PUT.');
    }

    return conMotor(() => {
        const piernas = construirPiernasRatio({
            variante: 'BACKSPREAD',
            tipo,
            k1: body.k1,
            k2: body.k2,
            ratio: {
                corto: 1,
                largo: 2,
            },
        });

        aplicarPrimas(piernas, body.primas);

        const a = analizarPosicion(piernas, body.mercado);

        const m = body.mercado;

        return {
            ticker,
            estrategia: 'BACKSPREAD',
            tipo_opcion: tipo,

            ratio: {
                corto: 1,
                largo: 2,
            },

            mercado: {
                precio_subyacente: Number(m.precio_subyacente),
                T: redondear(a.vencimiento_referencia.T, 6),
                tasa_libre_riesgo: Number(m.tasa_libre_riesgo),
                volatilidad:
                    m.volatilidad === undefined
                        ? undefined
                        : Number(m.volatilidad),
                dividendos:
                    m.dividendos === undefined || m.dividendos === null
                        ? 0
                        : Number(m.dividendos),
            },

            piernas: formatearPiernas(a.piernas),

            analisis: formatearAnalisis(a),

            curva: curvaPL(piernas, m).map((c) => ({
                precio: redondear(c.precio, 2),
                pl_vencimiento: redondear(c.pl_vencimiento),
                pl_hoy: redondear(c.pl_hoy),
            })),

            escenarios: (() => {
                const e = escenarios(piernas, m);

                return {
                    precio: e.precio.map((x) => ({
                        cambio_precio: x.cambio_precio,
                        precio: redondear(x.precio, 2),
                        pl_vencimiento: redondear(x.pl_vencimiento),
                        pl_hoy: redondear(x.pl_hoy),
                    })),

                    volatilidad: e.volatilidad.map((x) => ({
                        cambio_volatilidad: x.cambio_volatilidad,
                        pl_vencimiento: redondear(x.pl_vencimiento),
                        pl_hoy: redondear(x.pl_hoy),
                    })),
                };
            })(),

            avisos: a.avisos,
        };
    });
};

// CREATE
export const crear = async (body) => {
    const datos = prepararDatos(body);

    return await Backspread.create(datos);
};

// READ - LIST
export const listar = async (query = {}) => {
    const pagina = Math.max(1, Number(query.pagina) || 1);
    const limite = Math.min(100, Math.max(1, Number(query.limite) || 10));

    const filtro = {};

    if (query.ticker) {
        filtro.ticker = normalizarTicker(query.ticker);
    }

    if (query.tipo_opcion) {
        const tipo = String(query.tipo_opcion).trim().toUpperCase();

        if (!['CALL', 'PUT'].includes(tipo)) {
            throw boom.badRequest('tipo_opcion debe ser CALL o PUT.');
        }

        filtro.tipo_opcion = tipo;
    }

    const [total, backspreads] = await Promise.all([
        Backspread.countDocuments(filtro),

        Backspread.find(filtro)
            .sort({ createdAt: -1 })
            .skip((pagina - 1) * limite)
            .limit(limite),
    ]);

    return {
        total,
        pagina,
        limite,
        paginas: Math.ceil(total / limite),
        backspreads,
    };
};

// READ - ONE
export const obtener = async (id) => {
    validarId(id);

    const backspread = await Backspread.findById(id);

    if (!backspread) {
        throw boom.notFound('Backspread no encontrado.');
    }

    return backspread;
};

// UPDATE
export const actualizar = async (id, body) => {
    validarId(id);

    const datos = prepararDatos(body);

    const backspread = await Backspread.findByIdAndUpdate(
        id,
        datos,
        {
            new: true,
            runValidators: true,
        }
    );

    if (!backspread) {
        throw boom.notFound('Backspread no encontrado.');
    }

    return backspread;
};

// DELETE
export const eliminar = async (id) => {
    validarId(id);

    const backspread = await Backspread.findByIdAndDelete(id);

    if (!backspread) {
        throw boom.notFound('Backspread no encontrado.');
    }

    return {
        mensaje: 'Backspread eliminado correctamente.',
        id: backspread._id,
    };
};
