import { OK } from '../../../middlewares/resp.handler.js';
import { getBroker, nombreBroker } from '../services/brokers/index.js';

export const listarOrdenes = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const brokerNombre = nombreBroker(req.query.broker || 'alpaca'); // la cabecera x-broker gana
        const { status, after, until, limit } = req.query;
        const ordenes = await broker.listarOrdenes({ status, after, until, limit });
        res.status(200).json(OK('Órdenes del broker obtenidas.', {
            broker: brokerNombre,
            total: ordenes.length,
            ordenes: ordenes.map((o) => ({
                id: o.id,
                cliente_orden_id: o.client_order_id,
                simbolo: o.symbol,
                lado: o.side,
                tipo: o.type,
                qty: o.qty,
                filled_qty: o.filled_qty,
                limite: o.limit_price,
                estado: o.status,
                created_at: o.created_at,
                filled_at: o.filled_at,
                canceled_at: o.canceled_at,
            })),
        }));
    } catch (error) { next(error); }
};

export const getOrden = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const orden = await broker.consultarOrden(req.params.id);
        res.status(200).json(OK('Orden obtenida.', orden));
    } catch (error) { next(error); }
};

export const cancelarOrden = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const resultado = await broker.cancelarOrden(req.params.id);
        res.status(200).json(OK('Orden cancelada.', resultado));
    } catch (error) { next(error); }
};
