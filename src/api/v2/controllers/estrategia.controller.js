import estrategiasService from '../services/estrategias.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (error.code === '23505') return boom.conflict('Ya existe una estrategia con ese nombre.');
  if (error.code === '23503') return boom.conflict('La estrategia está referenciada por otros registros y no se puede eliminar.');
  if (['23502', '23514', '22P02', 'PGRST204'].includes(error.code)) {
    return boom.badRequest(error.message);
  }
  return boom.internal(error.message);
};

//GET - todas las estrategias
export const getEstrategiasList = async (req, res, next) => {
  try {
    const lista = await estrategiasService.listar();
    res.status(200).json(OK('Estrategias obtenidas.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - una estrategia por id
export const getEstrategiaItem = async (req, res, next) => {
  try {
    const item = await estrategiasService.obtener(req.params.id);
    if (!item) {
      throw boom.notFound('No se encontró la estrategia requerida.');
    }
    res.status(200).json(OK('Estrategia obtenida.', item));
  } catch (error) {
    next(traducirError(error));
  }
};

//POST - crear estrategia
export const createEstrategia = async (req, res, next) => {
  try {
    const nueva = await estrategiasService.crear(req.body);
    res.status(201).json(OK('Estrategia creada.', nueva));
  } catch (error) {
    next(traducirError(error));
  }
};

//PUT - actualizar estrategia (solo campos permitidos)
export const updateEstrategia = async (req, res, next) => {
  try {
    const actualizada = await estrategiasService.actualizar(req.params.id, req.body);
    if (!actualizada) {
      throw boom.notFound('No se encontró la estrategia requerida.');
    }
    res.status(200).json(OK('Estrategia actualizada.', actualizada));
  } catch (error) {
    next(traducirError(error));
  }
};

//DELETE - eliminar estrategia
export const deleteEstrategia = async (req, res, next) => {
  try {
    const eliminada = await estrategiasService.eliminar(req.params.id);
    if (!eliminada) {
      throw boom.notFound('No se encontró la estrategia requerida.');
    }
    res.status(200).json(OK('Estrategia eliminada.', eliminada));
  } catch (error) {
    next(traducirError(error));
  }
};
