// =====================================================================================================
// ARCHIVO: controllers/brokersEstado.controller.js  →  CONTROLADOR DE ESTADO DE LOS BROKERS
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { estadoBrokers } from '../services/brokersEstado.service.js';

// GET /brokers. Respuesta con la misma forma que el resto de la API: { message, data, success, fail }
// GET /brokers: dice qué brokers están configurados (Alpaca, Webull, IBKR) y cuál está activo.
export const getBrokers = (req, res, next) => {
    try {
        const actual = String(req.headers['x-broker'] ?? 'alpaca').trim().toLowerCase() || 'alpaca';
        res.status(200).json({ message: 'Brokers disponibles.', data: estadoBrokers(actual), success: true, fail: false });
    } catch (error) { next(error); }
};
