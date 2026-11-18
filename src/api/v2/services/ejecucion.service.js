// =====================================================================================================
// ARCHIVO: services/ejecucion.service.js  →  ENVIAR UN RATIO SPREAD AL BROKER Y VER SI SE LLENÓ
// QUÉ HACE: arma una orden "multi-pierna" (mleg = las 2 patas en una sola orden) y la manda a Alpaca;
//   después consulta si ya se ejecutó (filled) y pasa la posición a ABIERTA.
// POR QUÉ UNA SOLA ORDEN: si se mandaran las patas por separado, una podría llenarse y la otra no (quedarías descubierto).
// ESTADOS: BORRADOR → ENVIADA → ABIERTA.
// =====================================================================================================
//Este servicio maneja la lógica de enviar la orden multi-leg a Alpaca y consultar su estado.
import boom from '@hapi/boom';
import RatioSpread from '../models/ratioSpread.js';
import { etiquetaBroker, getBroker, getBrokerDeOrden, nombreParaGuardar } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';
import { validarObjectId } from './referencias.service.js';
import { apartar, liberar, enviarSinDuplicar } from './ordenSegura.service.js';

// cargar: valida el id de Mongo y trae la posición; si no existe → 404.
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
    // Cada pata se traduce al formato de Alpaca: COMPRA → buy / buy_to_open, VENTA → sell / sell_to_open.
    //   ratio_qty = cuántos contratos de esa pata por cada spread (ej. 1 comprado : 2 vendidos).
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
    // qty '1' = un spread; 'market' = al precio que haya; 'day' = si no se llena hoy, se cancela al cierre.
    const ordenPayload = {
        order_class: 'mleg',
        qty: '1', // 1 spread
        type: 'market', // o 'limit' si tuviéramos un precio
        time_in_force: 'day',
        legs,
    };

    // Candado: si llegan dos peticiones al mismo tiempo, solo una manda la orden; la otra recibe 409.
    // Antes las dos leían BORRADOR y las dos mandaban la orden (dos spreads reales en Alpaca).
    // apartar = "candado" en Mongo: solo una petición a la vez puede pasar de BORRADOR a enviar (ver ordenSegura.service.js).
    await apartar(RatioSpread, doc, { 'broker.orden_id': { $in: [null] } }, `/estrategias/ratio-spread/${doc._id}/seguimiento`);
    // Un id por intento de envío: Alpaca no acepta dos órdenes con el mismo id (si la respuesta se pierde y se
    // reintenta, se recupera la orden que sí llegó). Si Alpaca la rechaza, la posición vuelve a BORRADOR y el
    // siguiente intento usa otro número.
    // client_order_id = "ratio-<id>-abrir-<intento>": un nombre único por intento para que Alpaca no acepte la misma orden dos veces.
    const intento = (doc.broker?.intentos ?? 0) + 1;
    const clientOrderId = `ratio-${doc._id}-abrir-${intento}`;

    try {
        const broker = getBroker('alpaca');
        const respuestaAlpaca = await enviarSinDuplicar(broker, { ...ordenPayload, client_order_id: clientOrderId });

        // Guardamos el ID y cambiamos el estado
        doc.estado = 'ENVIADA';
        doc.broker = {
            ...doc.broker,
            nombre: nombreParaGuardar('alpaca'), // /seguimiento usa este broker
            orden_id: respuestaAlpaca.id,
            estado_orden: respuestaAlpaca.status,
            enviada_en: new Date(),
            client_order_id: clientOrderId,
            intentos: intento,
        };
        await doc.save();

        return {
            message: `Orden enviada a ${etiquetaBroker()} exitosamente.`,
            estado: doc.estado,
            orden_id: respuestaAlpaca.id,
            client_order_id: clientOrderId,
            alpaca: respuestaAlpaca,
        };
    } catch (error) {
        // 6.3 Documentar rechazo por patas descubiertas
        // "uncovered" = Alpaca rechazó porque la cuenta no permite patas vendidas sin cobertura (naked): la posición regresa a BORRADOR.
        if (error.isBoom && String(error.message).includes('uncovered')) {
            doc.estado = 'BORRADOR'; // Se queda en borrador porque falló
            doc.broker.estado_orden = 'RECHAZADA_POR_BROKER';
            doc.broker.orden_id = null;
            doc.broker.intentos = intento;
            await doc.save();
            throw boom.badRequest(`${etiquetaBroker()} rechazó la orden: La cuenta no tiene permisos para patas vendidas descubiertas (naked options). Debes operar variantes cubiertas o Backspreads que resulten en posición neta larga.`);
        }
        throw error;
    // finally: pase lo que pase (éxito o error) se quita el candado.
    } finally {
        await liberar(RatioSpread, doc._id);
    }
};

// 6.2 GET /:id/seguimiento
// seguimiento: pregunta al broker por la orden. filled = se ejecutó → se guarda el precio promedio y la posición queda ABIERTA.
export const seguimiento = async (id) => {
    const doc = await cargar(id);
    
    if (!doc.broker?.orden_id) {
        throw boom.badRequest(`Esta posición no tiene una orden enviada a ${etiquetaBroker(doc.broker?.nombre)}.`);
    }

    const broker = getBrokerDeOrden(doc.broker?.nombre);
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
