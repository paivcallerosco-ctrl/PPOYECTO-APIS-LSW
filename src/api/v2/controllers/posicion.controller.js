// =====================================================================================================
// ARCHIVO: controllers/posicion.controller.js  →  CONTROLADOR DE POSICIONES (SOLO LECTURA)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as PosicionServices from '../services/posicion.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - todas las posiciones
// GET /posiciones: todas las posiciones del Wheel.
export const getPosicionesList = async (req, res, next) => {
  try {
    const lista = await PosicionServices.getPosicionesList(req.query);
    res.status(200).json(OK('Posiciones obtenidas.', lista));
  } catch (error) {
    next(error);
  }
};

//GET - una posición por id
// GET /posiciones/:id: una posición; si no existe → 404.
export const getPosicionItem = async (req, res, next) => {
  try {
    const item = await PosicionServices.getPosicionItem(req.params.id);
    if (!item) {
      throw boom.notFound('No se encontró la posición requerida.');
    }
    res.status(200).json(OK('Posición obtenida.', item));
  } catch (error) {
    next(error);
  }
};