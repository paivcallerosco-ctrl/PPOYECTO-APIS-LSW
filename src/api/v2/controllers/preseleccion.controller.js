// =====================================================================================================
// ARCHIVO: controllers/preseleccion.controller.js  →  CONTROLADOR DE PRESELECCIÓN DE EMPRESAS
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
import * as PreseleccionService from '../services/preseleccion.service.js';

// GET /analisis/preseleccion: filtra el universo (S&P 500) y regresa las empresas con mejores condiciones.
export const getPreseleccion = async (req, res, next) => {
    try {
        const resultado = await PreseleccionService.preseleccion(req.query);
        res.status(200).json(OK('Preselección calculada.', resultado));
    } catch (error) {
        next(error);
    }
};
