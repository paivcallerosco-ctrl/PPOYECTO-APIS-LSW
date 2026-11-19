// =====================================================================================================
// ARCHIVO: controllers/cadenaVivo.controller.js  →  CONTROLADOR DE CADENA DE OPCIONES EN VIVO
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
import { obtenerCadenaVivo } from '../services/cadenaVivo.service.js';
import { obtenerVencimientos } from '../services/vencimientos.service.js';

// GET /cadenas-opciones/:ticker/vivo?broker=&vencimiento=&tipo=
// GET /cadenas-opciones/:ticker/vivo: pide al broker la cadena de HOY (bid, ask, delta, IV) sin guardarla.
export const getCadenaVivo = async (req, res, next) => {
    try {
        res.status(200).json(OK('Cadena obtenida del broker.', await obtenerCadenaVivo(req.params.ticker, req.query)));
    } catch (error) {
        next(error);
    }
};
// GET /cadenas-opciones/:ticker/vencimientos: todas las fechas de vencimiento reales que Alpaca lista para el ticker.
export const getVencimientos = async (req, res, next) => {
    try {
        res.status(200).json(OK('Vencimientos reales del broker.', await obtenerVencimientos(req.params.ticker, req.query)));
    } catch (error) {
        next(error);
    }
};
