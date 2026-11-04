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

// 1. ANÁLISIS (Con validaciones estrictas)
export const analizar = (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, precio_subyacente, volatilidad } = body;

    if (!['CASH_SECURED_PUT', 'COVERED_CALL'].includes(tipo_operacion)) {
        throw boom.badRequest('tipo_operacion inválido.');
    }
    
    const T = calcularT(fecha_vencimiento);
    if (!(T > 0)) throw boom.badRequest('El vencimiento debe ser futuro.');

    // 👇 VALIDACIONES AGREGADAS PARA EVITAR NULLS Y NEGATIVOS
    const S = Number(precio_subyacente);
    if (!(S > 0)) throw boom.badRequest('precio_subyacente es obligatorio y debe ser mayor a 0.');
    
    const K = Number(strike);
    if (!(K > 0)) throw boom.badRequest('strike debe ser mayor a 0.');

    const prima = Number(prima_cobrada);
    if (!(prima >= 0)) throw boom.badRequest('prima_cobrada no puede ser negativa.');
    
    const cant = Number(contratos) || 1;
    if (!Number.isInteger(cant) || cant < 1) throw boom.badRequest('contratos debe ser un entero mayor o igual a 1.');
    // 👆 FIN DE VALIDACIONES

    const sigma = Number(volatilidad) || 0.30;

    const tipoOpcion = tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
    const g = griegas(tipoOpcion, S, K, T, 0.05, sigma, 0);
    
    let capital_asegurado = tipo_operacion === 'CASH_SECURED_PUT' ? K * 100 * cant : S * 100 * cant;
    let rendimientoPeriodo = (prima * 100 * cant) / capital_asegurado;
    let rendimiento_anualizado = rendimientoPeriodo * (365 / (T * 365));

    const punto_equilibrio = tipo_operacion === 'CASH_SECURED_PUT' ? K - prima : S - prima;

    return {
        ticker, tipo_operacion, strike: K, fecha_vencimiento, precio_subyacente: S, T: Number(T.toFixed(6)),
        analisis: {
            griegas: { delta: Number(g.delta.toFixed(4)), theta: Number(g.theta.toFixed(4)) },
            capital_asegurado: Number(capital_asegurado.toFixed(2)),
            ingreso_prima_total: Number((prima * 100 * cant).toFixed(2)),
            rendimiento_anualizado: Number((rendimiento_anualizado * 100).toFixed(2)),
            probabilidad_asignacion: Number((Math.abs(g.delta) * 100).toFixed(2)),
            punto_equilibrio: Number(punto_equilibrio.toFixed(2)),
        }
    };
};

// 2. CREAR (Genera el ciclo_id o usa el que venga en el body)
export const crear = async (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, fecha_apertura, ciclo_id } = body;
    
    // Si no viene ciclo_id, generamos uno nuevo
    const finalCicloId = ciclo_id || new mongoose.Types.ObjectId().toString();
    
    // Nos aseguramos de que los datos sean numéricos antes de operar
    const K = Number(strike);
    const prima = Number(prima_cobrada);
    const cant = Number(contratos) || 1;
    
    // Calculamos el costo base ajustado
    const costo_base = tipo_operacion === 'CASH_SECURED_PUT' ? K - prima : null;

    const doc = new Posicion({
        ticker, tipo_operacion, strike: K, fecha_vencimiento, prima_cobrada: prima, contratos: cant, fecha_apertura,
        estado: 'ABIERTA', 
        ciclo_id: finalCicloId,
        costo_base_ajustado: costo_base,
        primas_totales: prima * 100 * cant
    });

    try { return await doc.save(); } 
    catch (error) { throw boom.badRequest(error.message); }
};

// 3. AVANZAR (Con transacciones y salidas completas)
export const avanzar = async (id, body = {}) => {
    validarObjectId(id);
    const { accion } = body; // 'ASIGNAR', 'EXPIRAR', 'EJERCER'
    
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const doc = await Posicion.findById(id).session(session);
        if (!doc) throw boom.notFound('Posición no encontrada.');
        if (doc.estado !== 'ABIERTA') throw boom.badRequest('La posición ya está cerrada.');

        // Salida 1: EXPIRAR (El Put no se ejerció, nos quedamos con la prima)
        if (accion === 'EXPIRAR') {
            doc.estado = 'EXPIRADA';
            await doc.save({ session });
            await session.commitTransaction();
            return { mensaje: 'Posición expirada. Prima asegurada.', posicion: doc };
        }

        // Salida 2: ASIGNAR (El Put se convierte en Acciones)
        if (accion === 'ASIGNAR' && doc.tipo_operacion === 'CASH_SECURED_PUT') {
            doc.estado = 'ASIGNADA';
            await doc.save({ session });

            const acciones = new Posicion({
                ticker: doc.ticker, tipo_operacion: 'ACCIONES', contratos: doc.contratos,
                precio_entrada: doc.costo_base_ajustado, // Costo ajustado
                fecha_apertura: new Date(), estado: 'ABIERTA',
                ciclo_id: doc.ciclo_id, primas_totales: doc.primas_totales
            });
            await acciones.save({ session });
            await session.commitTransaction();
            return { mensaje: 'Put asignado. Acciones creadas con costo ajustado.', nueva_posicion: acciones };
        }

        // Salida 3: EJERCER (El Call se lleva las acciones)
        if (accion === 'EJERCER' && doc.tipo_operacion === 'COVERED_CALL') {
            // Buscamos las acciones de este mismo ciclo para cerrarlas
            const acciones = await Posicion.findOne({ ciclo_id: doc.ciclo_id, tipo_operacion: 'ACCIONES', estado: 'ABIERTA' }).session(session);
            
            if (!acciones) throw boom.badRequest('No se encontraron acciones abiertas para este ciclo.');
            if (doc.strike < acciones.precio_entrada) throw boom.badRequest('El strike del Call debe ser mayor o igual al costo base.');

            doc.estado = 'CERRADA';
            doc.fecha_cierre = new Date();
            await doc.save({ session });

            acciones.estado = 'CERRADA';
            acciones.fecha_cierre = new Date();
            await acciones.save({ session });
            
            await session.commitTransaction();
            return { mensaje: 'Wheel completado. Acciones llamadas y ciclo cerrado.', posicion: doc };
        }

        throw boom.badRequest('Acción inválida o no corresponde al tipo de posición.');

    } catch (error) {
        await session.abortTransaction();
        throw error.isBoom ? error : boom.internal(error);
    } finally {
        session.endSession();
    }
};

// 4. RESUMEN DEL CICLO (P&L, primas y costo base)
export const resumenCiclo = async (ciclo_id) => {
    const posiciones = await Posicion.find({ ciclo_id }).sort({ createdAt: 1 });
    if (posiciones.length === 0) throw boom.notFound('No se encontró el ciclo.');

    let primasTotales = 0;
    let accionesAbiertas = false;

    posiciones.forEach(p => {
        if (p.tipo_operacion !== 'ACCIONES') primasTotales += (p.prima_cobrada * 100 * p.contratos) || 0;
        if (p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA') accionesAbiertas = true;
    });

    return {
        ciclo_id,
        estado_general: accionesAbiertas ? 'EN_PROCESO' : (posiciones.some(p => p.estado === 'CERRADA' || p.estado === 'EXPIRADA') ? 'COMPLETADO' : 'INICIADO'),
        primas_totales_cobradas: primasTotales,
        historial: posiciones,
        nota: 'P&L realizado se calcula formalmente al vender las acciones al Call.'
    };
};

// 5. LISTAR TODAS LAS POSICIONES
export const listar = async (query = {}) => {
    const filtro = {};
    if (query.ticker) filtro.ticker = String(query.ticker).toUpperCase();
    if (query.estado) filtro.estado = String(query.estado).toUpperCase();
    
    // Filtramos para traer todo lo relacionado con el Wheel
    filtro.tipo_operacion = { $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'] };
    
    return await Posicion.find(filtro).sort({ createdAt: -1 });
};