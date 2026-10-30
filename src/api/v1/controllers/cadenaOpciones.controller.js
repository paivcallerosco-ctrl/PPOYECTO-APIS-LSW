import * as CadenaOpcionesServices from '../services/cadenaOpciones.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js'; // ajusta la ruta

//GET - todas las cadenas
export const getCadenasList = async (req, res, next) => {
  try {
    const cadenasList = await CadenaOpcionesServices.getCadenasList();
    res.status(200).json(OK('Cadenas de opciones obtenidas.', cadenasList));
  } catch (error) {
    next(error);
  }
};

//GET - una cadena por id
export const getCadenaItem = async (req, res, next) => {
  try {
    const cadenaItem = await CadenaOpcionesServices.getCadenaItem(req.params.id);
    if (!cadenaItem) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones obtenida.', cadenaItem));
  } catch (error) {
    next(error);
  }
};

//POST - crear cadena
export const createCadena = async (req, res, next) => {
  try {
    const nuevaCadena = await CadenaOpcionesServices.createCadena(req.body);
    res.status(201).json(OK('Cadena de opciones creada.', nuevaCadena));
  } catch (error) {
    next(error);
  }
};

//PUT - reemplazar cadena (con los validadores del esquema)
export const updateCadena = async (req, res, next) => {
  try {
    const cadena = await CadenaOpcionesServices.updateCadena(req.params.id, req.body);
    if (!cadena) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones actualizada.', cadena));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar cadena
export const deleteCadena = async (req, res, next) => {
  try {
    const cadena = await CadenaOpcionesServices.deleteCadena(req.params.id);
    if (!cadena) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones eliminada.', cadena));
  } catch (error) {
    next(error);
  }
};
