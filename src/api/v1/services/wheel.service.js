import boom from '@hapi/boom';
import mongoose from 'mongoose';
import Posicion from '../models/Posicion.js';
import { precioBS, griegas } from '../quant/valuar.js';
import { validarObjectId } from './referencias.service.js';
import { getBroker } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};

// 1. ANÁLISIS (Con validaciones estrictas)
export const analizar = (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, precio_subyacente, volatilidad } = body;

    if (!['CASH_SECURED_PUT', 'COVERED_CALL'].includes(tipo_operacion)) throw boom.badRequest('tipo_operacion inválido.');
    
    const T = calcularT(fecha_vencimiento);
    if (!(T > 0)) throw boom.badRequest('El vencimiento debe ser futuro.');

    const S = Number(precio_subyacente);
    if (!(S > 0)) throw boom.badRequest('precio_subyacente es obligatorio y debe ser mayor a 0.');
    
    const K = Number(strike);
    if (!(K > 0)) throw boom.badRequest('strike debe ser mayor a 0.');

    const prima = Number(prima_cobrada);
    if (!(prima >= 0)) throw boom.badRequest('prima_cobrada no puede ser negativa.');
    
    const cant = Number(contratos) || 1;
    if (!Number.isInteger(cant) || cant < 1) throw boom.badRequest('contratos debe ser un entero mayor o igual a 1.');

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

// 2. CREAR (Con validación de Acciones para el Covered Call)
export const crear = async (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, fecha_apertura, ciclo_id } = body;
    
    const finalCicloId = ciclo_id || new mongoose.Types.ObjectId().toString();
    
    const K = Number(strike);
    const prima = Number(prima_cobrada);
    const cant = Number(contratos) || 1;
    
    // Validar acciones para Covered Call
    if (tipo_operacion === 'COVERED_CALL') {
        const accionesExistentes = await Posicion.findOne({ ciclo_id: finalCicloId, tipo_operacion: 'ACCIONES', estado: 'ABIERTA' });
        if (!accionesExistentes) {
            throw boom.badRequest('No tienes acciones abiertas en este ciclo. Debes asignar un Put primero.');
        }
    }

    const costo_base = tipo_operacion === 'CASH_SECURED_PUT' ? (K - prima) : null;

    const doc = new Posicion({
        ticker, tipo_operacion, strike: K, fecha_vencimiento, prima_cobrada: prima, contratos: cant, fecha_apertura,
        estado: 'ABIERTA', 
        ciclo_id: finalCicloId,
        costo_base_ajustado: costo_base,
        primas_totales: prima * 100 * cant
    });

    try { 
        const guardado = await doc.save();

        if (tipo_operacion === 'COVERED_CALL') {
            const acciones = await Posicion.findOne({ ciclo_id: finalCicloId, tipo_operacion: 'ACCIONES', estado: 'ABIERTA' });
            if (acciones) {
                acciones.costo_base_ajustado = acciones.costo_base_ajustado - prima;
                await acciones.save();
            }
        }

        return guardado;
    } 
    catch (error) { throw boom.badRequest(error.message); }
};

// 3. AVANZAR
export const avanzar = async (id, body = {}) => {
    validarObjectId(id);
    const { accion } = body; 
    
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const doc = await Posicion.findById(id).session(session);
        if (!doc) throw boom.notFound('Posición no encontrada.');
        if (doc.estado !== 'ABIERTA') throw boom.badRequest('La posición ya está cerrada.');

        if (accion === 'EXPIRAR') {
            doc.estado = 'EXPIRADA';
            await doc.save({ session });
            await session.commitTransaction();
            return { mensaje: 'Posición expirada. Prima asegurada.', posicion: doc };
        }

        if (accion === 'ASIGNAR' && doc.tipo_operacion === 'CASH_SECURED_PUT') {
            doc.estado = 'ASIGNADA';
            await doc.save({ session });

            const acciones = new Posicion({
                ticker: doc.ticker, tipo_operacion: 'ACCIONES', contratos: doc.contratos,
                precio_entrada: doc.costo_base_ajustado,
                fecha_apertura: new Date(), estado: 'ABIERTA',
                ciclo_id: doc.ciclo_id, primas_totales: doc.primas_totales
            });
            await acciones.save({ session });
            await session.commitTransaction();
            return { mensaje: 'Put asignado. Acciones creadas con costo ajustado.', nueva_posicion: acciones };
        }

        if (accion === 'EJERCER' && doc.tipo_operacion === 'COVERED_CALL') {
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

// 4. RESUMEN DEL CICLO
export const resumenCiclo = async (ciclo_id) => {
    const posiciones = await Posicion.find({ ciclo_id }).sort({ createdAt: 1 });
    if (posiciones.length === 0) throw boom.notFound('No se encontró el ciclo.');

    let primasTotales = 0;
    let accionesAbiertas = false;
    let plRealizado = 0;

    posiciones.forEach(p => {
        if (p.tipo_operacion !== 'ACCIONES') primasTotales += (p.prima_cobrada * 100 * p.contratos) || 0;
        if (p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA') accionesAbiertas = true;
    });

    const callCerrado = posiciones.find(p => p.tipo_operacion === 'COVERED_CALL' && p.estado === 'CERRADA');
    const accionCerrada = posiciones.find(p => p.tipo_operacion === 'ACCIONES' && p.estado === 'CERRADA');

    if (callCerrado && accionCerrada) {
        const diferenciaAcciones = (callCerrado.strike - accionCerrada.precio_entrada) * 100 * callCerrado.contratos;
        plRealizado = diferenciaAcciones + primasTotales;
    }

    const calculado_en = new Date().toISOString();

    return {
        ciclo_id,
        estado_general: accionesAbiertas ? 'EN_PROCESO' : (posiciones.some(p => p.estado === 'CERRADA' || p.estado === 'EXPIRADA') ? 'COMPLETADO' : 'INICIADO'),
        calculado_en: calculado_en, 
        primas_totales_cobradas: primasTotales,
        pl_realizado_estimado: plRealizado,
        historial: posiciones,
        nota: 'P&L = (Diferencia de precio de las acciones) + (Total de primas cobradas).'
    };
};

// 5. LISTAR
export const listar = async (query = {}) => {
    const filtro = {};
    if (query.ticker) filtro.ticker = String(query.ticker).toUpperCase();
    if (query.estado) filtro.estado = String(query.estado).toUpperCase();
    filtro.tipo_operacion = { $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'] };
    return await Posicion.find(filtro).sort({ createdAt: -1 });
};

// 6. EJECUTAR EN ALPACA
export const ejecutar = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);
    
    if (!doc) throw boom.notFound('Posición no encontrada.');
    if (doc.estado !== 'BORRADOR' && doc.estado !== 'ABIERTA') {
        throw boom.conflict(`Solo se puede ejecutar una posición ABIERTA (estado actual: ${doc.estado}).`);
    }
    if (doc.tipo_operacion === 'ACCIONES') {
        throw boom.badRequest('No puedes enviar una orden de ACCIONES a Alpaca desde este endpoint.');
    }

    const tipoLetra = doc.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
    
    let simboloOCC = doc.simbolo_occ; 
    if (!simboloOCC) {
        simboloOCC = construirOCC({
            ticker: doc.ticker,
            fecha_vencimiento: doc.fecha_vencimiento,
            tipo: tipoLetra,
            strike: doc.strike
        });
    }

    const ordenPayload = {
        symbol: simboloOCC,
        qty: String(doc.contratos),
        side: 'sell', 
        type: 'limit', 
        limit_price: String(doc.prima_cobrada), 
        time_in_force: 'day',
    };

    try {
        const broker = getBroker('alpaca');
        const respuestaAlpaca = await broker.enviarOrden(ordenPayload);

        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre: 'ALPACA',
            orden_id: respuestaAlpaca.id,
            estado_orden: respuestaAlpaca.status,
            enviada_en: new Date(),
        };
        await doc.save();

        return {
            message: 'Orden enviada a Alpaca exitosamente.',
            estado: doc.estado,
            orden_id: respuestaAlpaca.id,
            alpaca: respuestaAlpaca,
        };
    } catch (error) {
        if (error.message && error.message.includes('market hours')) {
            throw boom.badRequest('La bolsa de valores está cerrada. Las órdenes de opciones solo se pueden enviar de 9:30 AM a 4:00 PM (hora de Nueva York).');
        }
        throw boom.badGateway(`Alpaca rechazó la orden: ${error.message}`);
    }
};

// 7. ESTADO EN VIVO
export const estadoEnVivo = async (ciclo_id) => {
    const posiciones = await Posicion.find({ ciclo_id, estado: { $in: ['ABIERTA', 'ASIGNADA'] } });
    if (posiciones.length === 0) throw boom.notFound('No hay posiciones abiertas en este ciclo.');

    const ticker = posiciones[0].ticker;
    const broker = getBroker('alpaca');
    
    let precioActual;
    try {
        const spots = await broker.obtenerSpot([ticker]);
        precioActual = spots[ticker];
    } catch (error) {
        throw boom.badGateway(`No se pudo obtener el precio actual de ${ticker}: ${error.message}`);
    }

    if (!precioActual) throw boom.badGateway(`No se encontró precio actual para ${ticker}.`);

    let plFlotante = 0;
    let detalles = [];

    posiciones.forEach(p => {
        if (p.tipo_operacion === 'CASH_SECURED_PUT') {
            const valorIntrinseco = Math.max(p.strike - precioActual, 0);
            const gananciaPrima = p.prima_cobrada - valorIntrinseco;
            const gananciaTotal = gananciaPrima * 100 * p.contratos;
            plFlotante += gananciaTotal;
            detalles.push({
                tipo: 'PUT VENDIDO',
                strike: p.strike,
                prima_cobrada: p.prima_cobrada,
                valor_actual: Number(valorIntrinseco.toFixed(2)),
                ganancia_flotante: Number(gananciaTotal.toFixed(2))
            });
        } 
        else if (p.tipo_operacion === 'ACCIONES') {
            const diferencia = precioActual - p.precio_entrada;
            const gananciaTotal = diferencia * 100 * p.contratos;
            plFlotante += gananciaTotal;
            detalles.push({
                tipo: 'ACCIONES',
                precio_entrada: p.precio_entrada,
                precio_actual: precioActual,
                ganancia_flotante: Number(gananciaTotal.toFixed(2))
            });
        }
        else if (p.tipo_operacion === 'COVERED_CALL') {
            const valorIntrinseco = Math.max(precioActual - p.strike, 0);
            const gananciaPrima = p.prima_cobrada - valorIntrinseco;
            const gananciaTotal = gananciaPrima * 100 * p.contratos;
            plFlotante += gananciaTotal;
            detalles.push({
                tipo: 'CALL VENDIDO',
                strike: p.strike,
                prima_cobrada: p.prima_cobrada,
                valor_actual: Number(valorIntrinseco.toFixed(2)),
                ganancia_flotante: Number(gananciaTotal.toFixed(2))
            });
        }
    });

    return {
        ciclo_id,
        ticker,
        precio_actual: precioActual,
        calculado_en: new Date().toISOString(),
        pl_flotante_total: Number(plFlotante.toFixed(2)),
        mensaje: plFlotante >= 0 ? `¡Estás ganando $${plFlotante.toFixed(2)}!` : `Vas perdiendo $${Math.abs(plFlotante).toFixed(2)}`,
        detalles
    };
};