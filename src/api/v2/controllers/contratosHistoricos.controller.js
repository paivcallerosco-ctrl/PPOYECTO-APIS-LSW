// =====================================================================================================
// ARCHIVO: controllers/contratosHistoricos.controller.js  →  CONTROLADOR DE CONTRATOS HISTÓRICOS DE OPCIONES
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
import * as ContratosHistoricosService from '../services/contratosHistoricos.service.js';

// GET /contratos-historicos: el contrato que existía en una fecha pasada (para la bitácora de señales).
export const getContratosHistoricos = async (req, res, next) => {
    try {
        res.status(200).json(OK('Contrato exacto de cada señal.', await ContratosHistoricosService.obtenerContratosHistoricos(req.query)));
    } catch (error) {
        next(error);
    }
};
