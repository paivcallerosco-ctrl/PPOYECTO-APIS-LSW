import boom from '@hapi/boom';
import GammaScalping from '../models/GammaScalping.js';
import { construirOCC } from '../utils/occ.js';
import { analizarPosicion } from '../quant/multipierna.js';
import { validarObjectId } from './referencias.service.js';

// POST /estrategias/gamma-scalping/analizar
export const analizar = (body) => {
    const { ticker, tipo_opcion, strike, fecha_vencimiento, cantidad_contratos, mercado } = body;
    
    // 1. Armamos las piernas para el motor
    const piernas = [
        {
            accion: 'COMPRA', // En Gamma Scalping generalmente se compran opciones ATM
            tipo: tipo_opcion,
            strike: Number(strike),
            cantidad: Number(cantidad_contratos),
            fecha_vencimiento
        }
    ];

    // 2. El motor F0 hace la magia
    const analisis = analizarPosicion(piernas, mercado);

    // 3. Calculamos las acciones necesarias para cubrir el Delta
    // Si compras 1 Call (Delta 0.5), necesitas vender 50 acciones para quedar neutral.
    // Multiplicamos por 100 porque 1 contrato = 100 acciones.
    const deltaTotal = analisis.griegas_netas.delta * 100;
    const acciones_requeridas = Math.round(-deltaTotal); // El signo negativo es para cubrir

    return {
        ...analisis,
        gamma_scalping_info: {
            acciones_requeridas_para_delta_neutral: acciones_requeridas,
            nota: acciones_requeridas > 0 
                ? `Debes COMPRAR ${acciones_requeridas} acciones para neutralizar el Delta.`
                : `Debes VENDER ${Math.abs(acciones_requeridas)} acciones para neutralizar el Delta.`
        }
    };
};

// POST /estrategias/gamma-scalping (Guardar)
export const crear = async (body) => {
    const analisis = analizar(body);

    const doc = new GammaScalping({
        ticker: body.ticker.toUpperCase(),
        tipo_opcion: body.tipo_opcion.toUpperCase(),
        strike: Number(body.strike),
        fecha_vencimiento: body.fecha_vencimiento,
        cantidad_contratos: Number(body.cantidad_contratos),
        accion_inicial: body.accion_inicial || 'COMPRA',
        mercado: body.mercado,
        estado: 'BORRADOR',
        analisis_inicial: {
            credito_neto: analisis.credito_neto,
            delta_neto: analisis.griegas_netas.delta,
            gamma_neta: analisis.griegas_netas.gamma,
            vega_neta: analisis.griegas_netas.vega,
            theta_neta: analisis.griegas_netas.theta,
            acciones_requeridas: analisis.gamma_scalping_info.acciones_requeridas_para_delta_neutral
        }
    });

    return await doc.save();
};

// POST /estrategias/gamma-scalping/:id/ajustar
export const ajustar = async (id, body) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);
    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');
    if (doc.estado !== 'ABIERTA') throw boom.conflict('La posición debe estar ABIERTA para ajustar.');

    const nuevoPrecio = Number(body.precio_subyacente);
    const acciones = Number(body.cantidad_acciones);
    
    // Aquí se registraría la compra/venta de acciones. 
    // En un sistema real, aquí llamarías a la API de Alpaca para hacer la orden de acciones.
    
    // Calculamos el nuevo Delta (simplificado para el registro)
    const deltaAntes = doc.ajustes.length ? doc.ajustes[doc.ajustes.length - 1].delta_despues : doc.analisis_inicial.delta_neto;
    const nuevoDelta = deltaAntes + (body.accion === 'COMPRA' ? (acciones / 100) : -(acciones / 100));

    doc.ajustes.push({
        precio_subyacente: nuevoPrecio,
        accion: body.accion,
        cantidad_acciones: acciones,
        delta_antes: deltaAntes,
        delta_despues: nuevoDelta,
        pl_acumulado: body.pl_acumulado || 0
    });

    await doc.save();
    return doc;
};
