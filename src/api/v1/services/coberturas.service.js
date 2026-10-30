import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';
import { precioBS, griegas } from '../quant/valuar.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;

export const analizarCobertura = async (body, tipoCobertura) => {
    const { ticker, cantidad_acciones, vencimiento, strike_put, strike_call } = body;
    if (!ticker || !cantidad_acciones) throw boom.badRequest('ticker y cantidad_acciones son obligatorios.');

    const broker = getBroker('alpaca');
    const spots = await broker.obtenerSpot([ticker]);
    const spot = spots[ticker.toUpperCase()];
    if (!spot) throw boom.badRequest('No se pudo obtener el precio spot.');

    const T = (new Date(vencimiento).getTime() - Date.now()) / MS_POR_ANIO;
    if (!(T > 0)) throw boom.badRequest('El vencimiento debe ser futuro.');

    // Necesitamos la IV y deltas de la cadena real para calcular bien
    const cadena = await broker.obtenerCadena(ticker, { vencimiento });
    const snapshots = cadena?.snapshots || {};

    const legs = [];
    let costoTotal = 0;
    let analisisTexto = '';

    // Buscar el PUT
    const putOCC = construirOCC({ ticker, fecha_vencimiento: vencimiento, tipo: 'PUT', strike: strike_put });
    const snapPut = snapshots[putOCC];
    if (!snapPut) throw boom.notFound(`No se encontró el contrato PUT con strike ${strike_put}.`);
    
    const primaPut = (snapPut.latestQuote.ap + snapPut.latestQuote.bp) / 2 || snapPut.latestTrade.p;
    costoTotal += primaPut;
    legs.push({ occ: putOCC, accion: 'COMPRA', prima: primaPut, tipo: 'PUT', strike: strike_put });

    if (tipoCobertura === 'COLLAR') {
        const callOCC = construirOCC({ ticker, fecha_vencimiento: vencimiento, tipo: 'CALL', strike: strike_call });
        const snapCall = snapshots[callOCC];
        if (!snapCall) throw boom.notFound(`No se encontró el contrato CALL con strike ${strike_call}.`);
        const primaCall = (snapCall.latestQuote.ap + snapCall.latestQuote.bp) / 2 || snapCall.latestTrade.p;
        costoTotal -= primaCall; // Restamos porque la vendemos
        legs.push({ occ: callOCC, accion: 'VENTA', prima: primaCall, tipo: 'CALL', strike: strike_call });
        analisisTexto = `Collar Spread: Proteges la caída comprando un Put en ${strike_put} y financias parte del costo vendiendo un Call en ${strike_call}.`;
    } else {
        analisisTexto = `Protective Put: Compras un seguro contra caídas con un Put en ${strike_put}.`;
    }

    return {
        ticker,
        spot,
        tipo_cobertura: tipoCobertura,
        cantidad_acciones,
        costo_neto_por_accion: costoTotal,
        costo_neto_total: costoTotal * cantidad_acciones,
        analisis: analisisTexto,
        legs,
    };
};

export const ejecutarCobertura = async (body, tipoCobertura) => {
    const analisis = await analizarCobertura(body, tipoCobertura);
    const broker = getBroker('alpaca');

    // 1. Enviar orden de acciones (si no las tienes, el profe asume que las tienes en la cuenta)
    // Alpaca no te deja vender un Call cubierto si no tienes las acciones, pero asumimos que ya están en la cuenta.

    // 2. Enviar orden de opciones
    const legs = analisis.legs.map(l => ({
        symbol: l.occ,
        ratio_qty: '1',
        side: l.accion === 'COMPRA' ? 'buy' : 'sell',
        position_intent: l.accion === 'COMPRA' ? 'buy_to_open' : 'sell_to_open',
    }));

    const ordenPayload = {
        order_class: 'mleg',
        qty: String(analisis.cantidad_acciones / 100), // 100 acciones = 1 contrato
        type: 'market',
        time_in_force: 'day',
        legs
    };

    try {
        const respuesta = await broker.enviarOrden(ordenPayload);
        return {
            message: `Orden de ${tipoCobertura} enviada.`,
            analisis,
            alpaca: respuesta
        };
    } catch (error) {
        throw boom.badGateway(`Error al enviar la orden de cobertura: ${error.message}`);
    }
};
