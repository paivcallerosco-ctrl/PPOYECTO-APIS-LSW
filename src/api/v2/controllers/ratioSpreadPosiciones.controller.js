import * as PosicionesServices from '../services/ratioSpreadPosiciones.service.js';
import { OK } from '../../../middlewares/resp.handler.js';
import * as EjecucionService from '../services/ejecucion.service.js';

//GET - listar posiciones (?ticker=&variante=&estado=)
export const listar = async (req, res, next) => {
  try {
    const lista = await PosicionesServices.listar(req.query);
    res.status(200).json(OK('Posiciones de Ratio Spread / Backspread obtenidas.', lista));
  } catch (error) {
    next(error);
  }
};

//GET - una posición por id
export const obtener = async (req, res, next) => {
  try {
    const item = await PosicionesServices.obtener(req.params.id);
    res.status(200).json(OK('Posición obtenida.', item));
  } catch (error) {
    next(error);
  }
};

//POST - crear posición (en BORRADOR, con su análisis)
export const crear = async (req, res, next) => {
  try {
    const nueva = await PosicionesServices.crear(req.body);
    res.status(201).json(OK('Posición creada.', nueva));
  } catch (error) {
    next(error);
  }
};

//PUT - actualizar posición (solo BORRADOR) y recalcular
export const actualizar = async (req, res, next) => {
  try {
    const actualizada = await PosicionesServices.actualizar(req.params.id, req.body);
    res.status(200).json(OK('Posición actualizada y recalculada.', actualizada));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar posición (solo BORRADOR)
export const eliminar = async (req, res, next) => {
  try {
    const eliminada = await PosicionesServices.eliminar(req.params.id);
    res.status(200).json(OK('Posición eliminada.', eliminada));
  } catch (error) {
    next(error);
  }
};

//GET - patas de una posición
export const listarPiernas = async (req, res, next) => {
  try {
    const piernas = await PosicionesServices.listarPiernas(req.params.id);
    res.status(200).json(OK('Patas obtenidas.', piernas));
  } catch (error) {
    next(error);
  }
};

//GET - una pata
export const obtenerPierna = async (req, res, next) => {
  try {
    const pierna = await PosicionesServices.obtenerPierna(req.params.id, req.params.piernaId);
    res.status(200).json(OK('Pata obtenida.', pierna));
  } catch (error) {
    next(error);
  }
};

//POST - agregar una pata y recalcular
export const agregarPierna = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.agregarPierna(req.params.id, req.body);
    res.status(201).json(OK('Pata agregada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//PUT - modificar una pata y recalcular
export const actualizarPierna = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.actualizarPierna(req.params.id, req.params.piernaId, req.body);
    res.status(200).json(OK('Pata actualizada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar una pata y recalcular
export const eliminarPierna = async (req, res, next) => {
  try {
    const resultado = await PosicionesServices.eliminarPierna(req.params.id, req.params.piernaId);
    res.status(200).json(OK('Pata eliminada y análisis recalculado.', resultado));
  } catch (error) {
    next(error);
  }
};


// POST /:id/ejecutar
export const ejecutar = async (req, res, next) => {
    try {
        const resultado = await EjecucionService.ejecutar(req.params.id);
        res.status(200).json(OK('Orden enviada al broker.', resultado));
    } catch (error) { next(error); }
};

// GET /:id/seguimiento
export const seguimiento = async (req, res, next) => {
    try {
        const resultado = await EjecucionService.seguimiento(req.params.id);
        res.status(200).json(OK('Seguimiento obtenido.', resultado));
    } catch (error) { next(error); }
};
