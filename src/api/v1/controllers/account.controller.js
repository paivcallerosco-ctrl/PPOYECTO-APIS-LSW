import { OK } from '../../../middlewares/resp.handler.js';
import { getBroker } from '../services/brokers/index.js';

export const getCuenta = async (req, res, next) => {
    try {
        const brokerNombre = req.query.broker || 'alpaca';
        const broker = getBroker(brokerNombre);
        const c = await broker.obtenerCuenta();
        res.status(200).json(OK('Cuenta del broker obtenida.', {
            broker: brokerNombre,
            numero_cuenta: c.account_number,
            estado: c.status,
            moneda: c.currency,
            efectivo: Number(c.cash),
            poder_compra: Number(c.buying_power),
            cartera: Number(c.portfolio_value),
            equidad: Number(c.equity),
            bloqueado: c.trading_blocked,
            patron_dia: c.pattern_day_trader,
            created_at: c.created_at,
        }));
    } catch (error) { next(error); }
};
