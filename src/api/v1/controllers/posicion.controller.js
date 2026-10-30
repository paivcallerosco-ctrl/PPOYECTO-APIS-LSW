import * as PosicionServices from '../services/posicion.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - todas las posiciones
export const getPosicionesList = async (req, res, next) => {
  try {
    const lista = await PosicionServices.getPosicionesList(req.query);
    res.status(200).json(OK('Posiciones obtenidas.', lista));
  } catch (error) {
    next(error);
  }
};

//GET - una posición por id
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

//POST - crear posición
export const createPosicion = async (req, res, next) => {
  try {
    const nueva = await PosicionServices.createPosicion(req.body);
    res.status(201).json(OK('Posición creada.', nueva));
  } catch (error) {
    next(error);
  }
};
