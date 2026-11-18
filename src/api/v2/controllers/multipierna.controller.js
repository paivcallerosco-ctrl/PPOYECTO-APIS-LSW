// =====================================================================================================
// ARCHIVO: controllers/multipierna.controller.js  →  CONTROLADOR DE MÉTRICAS DE POSICIONES DE VARIAS PIERNAS
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as MultipiernaServices from '../services/multipierna.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - métricas de una posición (piernas y mercado por query)
// GET /metrics: breakevens, máximos y griegas (piernas y mercado en la URL).
export const getMetrics = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMetricas(MultipiernaServices.entradaDesdeQuery(req.query));
    res.status(200).json(OK('Métricas calculadas.', datos));
  } catch (error) {
    next(error);
  }
};

//POST - equivalente de GET /metrics con piernas y mercado en el body
// POST /metrics: lo mismo pero con los datos en el body (más cómodo para muchas piernas).
export const postMetrics = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMetricas(MultipiernaServices.entradaDesdeBody(req.body));
    res.status(200).json(OK('Métricas calculadas.', datos));
  } catch (error) {
    next(error);
  }
};

//GET - matriz de P/L (piernas y mercado por query)
// GET /payoff-matrix: tabla de P/L por precio y por días o volatilidad.
export const getPayoffMatrix = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMatrizPayoff(MultipiernaServices.entradaDesdeQuery(req.query));
    res.status(200).json(OK('Matriz de P/L calculada.', datos));
  } catch (error) {
    next(error);
  }
};

//POST - equivalente de GET /payoff-matrix con piernas y mercado en el body
// POST /payoff-matrix: lo mismo con body.
export const postPayoffMatrix = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMatrizPayoff(MultipiernaServices.entradaDesdeBody(req.body));
    res.status(200).json(OK('Matriz de P/L calculada.', datos));
  } catch (error) {
    next(error);
  }
};
