// =====================================================================================================
// ARCHIVO: controllers/account.controller.js  →  CONTROLADOR DE CUENTA DEL BROKER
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

// GET /account: pide al broker (Alpaca por defecto, o el de ?broker= / x-broker) los datos de la cuenta y los traduce a español:
// efectivo, poder de compra, valor de la cartera, si está bloqueada y si es "pattern day trader".
export const getCuenta = async (req, res, next) => {
    try {
        const broker = getBroker(req.query.broker || 'alpaca');
        const brokerNombre = nombreBroker(req.query.broker || 'alpaca'); // la cabecera x-broker gana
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
