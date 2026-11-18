// =====================================================================================================
// ARCHIVO: controllers/empresas.controller.js  →  CONTROLADOR DE NOMBRE DE UNA EMPRESA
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
import * as EmpresasService from '../services/empresas.service.js';

// GET /empresas/...: regresa el nombre de una empresa a partir de su ticker.
export const getNombre = async (req, res, next) => {
    try {
        res.status(200).json(OK('Nombre de la empresa.', await EmpresasService.obtenerNombre(req.params.ticker)));
    } catch (error) {
        next(error);
    }
};
