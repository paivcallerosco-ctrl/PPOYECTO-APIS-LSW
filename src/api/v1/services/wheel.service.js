import boom from '@hapi/boom';
import mongoose from 'mongoose';
import Posicion from '../models/Posicion.js';
import { precioBS, griegas } from '../quant/valuar.js';
import { validarObjectId } from './referencias.service.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};

// Analiza matemáticamente una pata de The Wheel (CSP o CC)
export const analizar = (body) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, precio_subyacente, volatilidad } = body;

    if (!['CASH_SECURED_PUT', 'COVERED_CALL'].includes(tipo_operacion)) {
        throw boom.badRequest('tipo_operacion debe ser CASH_SECURED_PUT o COVERED_CALL.');
    }

    const T = calcularT(fecha_vencimiento);
    if (!(T > 0)) throw boom.badRequest('El vencimiento debe ser futuro.');

    const S = Number(precio_subyacente);
    if (!(S > 0)) throw boom.badRequest('precio_subyacente es obligatorio y debe ser > 0.');

    const prima = Number(prima_cobrada);
    if (!(prima >= 0)) throw boom.badRequest('prima_cobrada debe ser >= 0.');

    const cant = Number(contratos) || 1;
    const r = 0.05; // Tasa de referencia
    const sigma = Number(volatilidad) || 0.30;

    // Griegas teóricas usando el motor F0
    const tipoOpcion = tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
    const g = griegas(tipoOpcion, S, strike, T, r, sigma, 0);
    const precioTeorico = precioBS(tipoOpcion, S, strike, T, r, sigma, 0);

    let capital_asegurado = 0;
    let rendimiento_anualizado = 0;

    if (tipo_operacion === 'CASH_SECURED_PUT') {
        // En un CSP, el capital asegurado es el Strike x 100 x Contratos
        capital_asegurado = strike * 100 * cant;
        const rendimientoPeriodo = (prima * 100 * cant) / capital_asegurado;
        rendimiento_anualizado = rendimientoPeriodo * (365 / (T * 365)); // Anualizado
    } else {
        // En un Covered Call, el capital es el precio de la acción
        capital_asegurado = S * 100 * cant;
        const rendimientoPeriodo = (prima * 100 * cant) / capital_asegurado;
        rendimiento_anualizado = rendimientoPeriodo * (365 / (T * 365));
    }

    return {
        ticker,
        tipo_operacion,
        strike,
        fecha_vencimiento,
        precio_subyacente: S,
        T: Number(T.toFixed(6)),
        prima_cobrada: prima,
        contratos: cant,
        analisis: {
            precio_teorico_bs: Number(precioTeorico.toFixed(4)),
            griegas: {
                delta: Number(g.delta.toFixed(4)),
                gamma: Number(g.gamma.toFixed(4)),
                theta: Number(g.theta.toFixed(4)),
                vega: Number(g.vega.toFixed(4)),
            },
            capital_asegurado: Number(capital_asegurado.toFixed(2)),
            ingreso_prima_total: Number((prima * 100 * cant).toFixed(2)),
            rendimiento_anualizado: Number((rendimiento_anualizado * 100).toFixed(2)), // En porcentaje
            probabilidad_asignacion: Number((Math.abs(g.delta) * 100).toFixed(2)), // Delta es aprox prob.
            punto_equilibrio: tipo_operacion === 'CASH_SECURED_PUT' ? Number((strike - prima).toFixed(2)) : Number((S - prima).toFixed(2)),
        }
    };
};

// Crear una posición de The Wheel
export const crear = async (body) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, fecha_apertura } = body;

    // Validaciones básicas antes de mandar a Mongoose
    if (!['CASH_SECURED_PUT', 'COVERED_CALL'].includes(tipo_operacion)) {
        throw boom.badRequest('tipo_operacion inválido.');
    }

    const doc = new Posicion({
        ticker,
        tipo_operacion,
        strike,
        fecha_vencimiento,
        prima_cobrada,
        contratos,
        fecha_apertura,
        estado: 'ABIERTA',
    });

    try {
        return await doc.save();
    } catch (error) {
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

// Listar posiciones de The Wheel
export const listar = async (query = {}) => {
    const filtro = {};
    // Solo mostramos las operaciones que pertenecen a The Wheel
    filtro.tipo_operacion = { $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'] };
    
    if (query.ticker) filtro.ticker = String(query.ticker).toUpperCase();
    if (query.estado) filtro.estado = String(query.estado).toUpperCase();

    return await Posicion.find(filtro).sort({ createdAt: -1 });
};

// Avanzar el estado del Wheel (Pasar de CSP a Acciones, o de Acciones a CC)
export const avanzar = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);
    if (!doc) throw boom.notFound('Posición no encontrada.');

    if (doc.estado !== 'ABIERTA') {
        throw boom.badRequest(`Solo se pueden avanzar posiciones ABIERTAS (actual: ${doc.estado}).`);
    }

    if (doc.tipo_operacion === 'CASH_SECURED_PUT') {
        // Simulamos la asignación: el Put se convierte en 100 acciones
        doc.estado = 'ASIGNADA';
        
        // Creamos una nueva posición en la base de datos para las acciones resultantes
        const acciones = new Posicion({
            ticker: doc.ticker,
            tipo_operacion: 'ACCIONES',
            contratos: doc.contratos,
            precio_entrada: doc.strike,
            fecha_apertura: new Date(),
            estado: 'ABIERTA'
        });
        await acciones.save();
        await doc.save();

        return { mensaje: 'Put asignado. Se han creado las acciones correspondientes.', nueva_posicion: acciones };
    }

    if (doc.tipo_operacion === 'ACCIONES') {
        throw boom.badRequest('Para vender un Covered Call sobre estas acciones, crea una nueva posición con tipo_operacion="COVERED_CALL".');
    }

    if (doc.tipo_operacion === 'COVERED_CALL') {
        // Simulamos que las acciones fueron llamadas (Called Away)
        doc.estado = 'CERRADA';
        doc.fecha_cierre = new Date();
        await doc.save();
        return { mensaje: 'Covered Call ejecutado. Las acciones han sido llamadas y el Wheel se ha completado.', posicion: doc };
    }
};