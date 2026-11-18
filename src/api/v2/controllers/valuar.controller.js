// =====================================================================================================
// ARCHIVO: controllers/valuar.controller.js  →  CONTROLADOR DE VALUAR UNA OPCIÓN
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as ValuarServices from '../services/valuar.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//POST - valúa una opción y guarda el resultado en Mongo
// POST /valuar: precio Black-Scholes y Binomial y griegas de una opción; guarda el resultado en Mongo.
export const valuar = async (req, res, next) => {
  try {
    const valuacion = await ValuarServices.valuar(req.body);
    res.status(201).json(OK('Valuación calculada y guardada.', valuacion));
  } catch (error) {
    next(error);
  }
};
