// =====================================================================================================
// ARCHIVO: controllers/orders.controller.js  →  CONTROLADOR DE ÓRDENES DEL BROKER
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { OK } from '../../../middlewares/resp.handler.js';
import { getBroker, nombreBroker } from '../services/brokers/index.js';

// GET /orders: órdenes del broker (filtros status, after, until, limit) traducidas a español.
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

// GET /orders/:id: una orden.
export const getOrden = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const orden = await broker.consultarOrden(req.params.id);
        res.status(200).json(OK('Orden obtenida.', orden));
    } catch (error) { next(error); }
};

// DELETE /orders/:id: cancela una orden que todavía no se llena.
export const cancelarOrden = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const resultado = await broker.cancelarOrden(req.params.id);
        res.status(200).json(OK('Orden cancelada.', resultado));
    } catch (error) { next(error); }
};
