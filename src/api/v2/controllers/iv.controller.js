// =====================================================================================================
// ARCHIVO: controllers/iv.controller.js  →  CONTROLADOR DE VOLATILIDAD IMPLÍCITA
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as IvServices from '../services/iv.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//POST - volatilidad implícita (Newton-Raphson) vs Binomial
// POST /iv: con el precio de una opción calcula su IV (Newton-Raphson) y la compara con el Binomial.
export const calcularIV = async (req, res, next) => {
  try {
    const resultado = await IvServices.calcularIV(req.body);
    res.status(200).json(OK('Volatilidad implícita calculada.', resultado));
  } catch (error) {
    next(error);
  }
};
