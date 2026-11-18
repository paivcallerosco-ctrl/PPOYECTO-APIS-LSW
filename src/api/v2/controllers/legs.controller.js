// =====================================================================================================
// ARCHIVO: controllers/legs.controller.js  →  CONTROLADOR DE PATAS (PIERNAS) DE UN RATIO SPREAD
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as PosicionesServices from '../services/ratioSpreadPosiciones.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - patas de una posición (?posicion_id=)
// GET /legs?posicion_id=: las patas de una posición.
export const getLegsList = async (req, res, next) => {
  try {
    const piernas = await PosicionesServices.listarLegs(req.query);
    res.status(200).json(OK('Patas obtenidas.', piernas));
  } catch (error) {
    next(error);
  }
};

//GET - una pata por id
// GET /legs/:id: una pata.
export const getLegItem = async (req, res, next) => {
  try {
    const pierna = await PosicionesServices.obtenerLeg(req.params.id);
    res.status(200).json(OK('Pata obtenida.', pierna));
  } catch (error) {
    next(error);
  }
};

//POST - agregar una pata a una posición y recalcular
// POST /legs: agrega una pata y recalcula el análisis de la posición.
export const createLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.crearLeg(req.body);
    res.status(201).json(OK('Pata agregada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//PUT - modificar una pata y recalcular
// PUT /legs/:id: cambia una pata y recalcula.
export const updateLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.actualizarLeg(req.params.id, req.body);
    res.status(200).json(OK('Pata actualizada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar una pata y recalcular
// DELETE /legs/:id: quita una pata y recalcula.
export const deleteLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.eliminarLeg(req.params.id, req.query);
    res.status(200).json(OK('Pata eliminada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};
