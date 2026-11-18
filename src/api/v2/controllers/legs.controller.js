import * as PosicionesServices from '../services/ratioSpreadPosiciones.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - patas de una posición (?posicion_id=)
export const getLegsList = async (req, res, next) => {
  try {
    const piernas = await PosicionesServices.listarLegs(req.query);
    res.status(200).json(OK('Patas obtenidas.', piernas));
  } catch (error) {
    next(error);
  }
};

//GET - una pata por id
export const getLegItem = async (req, res, next) => {
  try {
    const pierna = await PosicionesServices.obtenerLeg(req.params.id);
    res.status(200).json(OK('Pata obtenida.', pierna));
  } catch (error) {
    next(error);
  }
};

//POST - agregar una pata a una posición y recalcular
export const createLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.crearLeg(req.body);
    res.status(201).json(OK('Pata agregada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//PUT - modificar una pata y recalcular
export const updateLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.actualizarLeg(req.params.id, req.body);
    res.status(200).json(OK('Pata actualizada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar una pata y recalcular
export const deleteLeg = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.eliminarLeg(req.params.id, req.query);
    res.status(200).json(OK('Pata eliminada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};
