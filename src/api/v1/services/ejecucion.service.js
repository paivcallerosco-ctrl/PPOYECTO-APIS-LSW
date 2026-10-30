//Este servicio maneja la lógica de enviar la orden multi-leg a Alpaca y consultar su estado.
import boom from '@hapi/boom';
import RatioSpread from '../models/ratioSpread.js';
import { getBroker } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';
import { validarObjectId } from './referencias.service.js';

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await RatioSpread.findById(id);
    if (!doc) throw boom.notFound('No se encontró la posición de Ratio Spread requerida.');
    return doc;
};

// 6.1 POST /:id/ejecutar
export const ejecutar = async (id) => {
    const doc = await cargar(id);
    
    if (doc.estado !== 'BORRADOR') {
        throw boom.conflict(`Solo se puede ejecutar una posición en BORRADOR (estado actual: ${doc.estado}).`);
    }
    if (!doc.piernas || doc.piernas.length !== 2) {
        throw boom.badRequest('La posición debe tener exactamente 2 patas para ejecutarse.');
    }

    // Asegurarnos de que las patas tengan su símbolo OCC
    const legs = doc.piernas.map((p) => {
        if (!p.simbolo_occ) {
            throw boom.badRequest(`La pata con strike ${p.strike} no tiene símbolo OCC. Edítala antes de ejecutar.`);
        }
        return {
            symbol: p.simbolo_occ,
            ratio_qty: String(p.cantidad), // Alpaca exige string
            side: p.accion === 'COMPRA' ? 'buy' : 'sell',
            position_intent: p.accion === 'COMPRA' ? 'buy_to_open' : 'sell_to_open',
        };
    });

    // Construimos la orden multi-leg (mleg)
    const ordenPayload = {
        order_class: 'mleg',
        qty: '1', // 1 spread
        type: 'market', // o 'limit' si tuviéramos un precio
        time_in_force: 'day',
        legs,
    };

    try {
        const broker = getBroker('alpaca');
        const respuestaAlpaca = await broker.enviarOrden(ordenPayload);

        // Guardamos el ID y cambiamos el estado
        doc.estado = 'ENVIADA';
        doc.broker = {
            ...doc.broker,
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
        // 6.3 Documentar rechazo por patas descubiertas
        if (error.isBoom && error.output.statusCode === 502 && error.message.includes('uncovered')) {
            doc.estado = 'BORRADOR'; // Se queda en borrador porque falló
            doc.broker.estado_orden = 'RECHAZADA_POR_BROKER';
            doc.broker.orden_id = null;
            await doc.save();
            throw boom.badRequest('Alpaca rechazó la orden: La cuenta no tiene permisos para patas vendidas descubiertas (naked options). Debes operar variantes cubiertas o Backspreads que resulten en posición neta larga.');
        }
        throw error;
    }
};

// 6.2 GET /:id/seguimiento
export const seguimiento = async (id) => {
    const doc = await cargar(id);
    
    if (!doc.broker?.orden_id) {
        throw boom.badRequest('Esta posición no tiene una orden enviada a Alpaca.');
    }

    const broker = getBroker('alpaca');
    const orden = await broker.consultarOrden(doc.broker.orden_id);

    // Si Alpaca dice que ya se llenó
    if (orden.status === 'filled') {
        const precioEjecucion = Number(orden.filled_avg_price);
        
        if (doc.estado !== 'ABIERTA') {
            doc.estado = 'ABIERTA';
            doc.broker.estado_orden = 'FILLED';
            doc.broker.precio_ejecucion = precioEjecucion;
            
            // Guardamos la foto en el arreglo de seguimiento
            doc.seguimiento.push({
                fecha: new Date(),
                precio_subyacente: doc.mercado.precio_subyacente, // Podrías actualizarlo con el spot real
                pl_real: 0, // Al abrir, el P/L real es 0 (menos comisiones)
                pl_previsto: doc.analisis?.credito_neto || 0,
            });
            
            await doc.save();
        }

        return {
            estado: doc.estado,
            llenado: true,
            precio_ejecucion: precioEjecucion,
            orden_alpaca: orden,
            seguimiento: doc.seguimiento,
        };
    }

    // Si sigue pendiente
    return {
        estado: doc.estado,
        llenado: false,
        orden_alpaca: orden,
        mensaje: 'La orden sigue pendiente en el mercado.',
    };
};
