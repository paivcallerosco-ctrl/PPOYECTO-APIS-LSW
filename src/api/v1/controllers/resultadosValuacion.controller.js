import resultadosService from '../services/resultadosValuacion.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (['23502', '23503', '23514', '22P02', 'PGRST204'].includes(error.code)) {
    return boom.badRequest(error.message);
  }
  return boom.internal(error.message);
};

//GET - todos los resultados
export const getResultadosList = async (req, res, next) => {
  try {
    const lista = await resultadosService.listar(req.query);
    res.status(200).json(OK('Resultados de valuación obtenidos.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - un resultado por id
export const getResultadoItem = async (req, res, next) => {
  try {
    const item = await resultadosService.obtener(req.params.id);
    if (!item) {
      throw boom.notFound('No se encontró el resultado de valuación requerido.');
    }
    res.status(200).json(OK('Resultado de valuación obtenido.', item));
  } catch (error) {
    next(traducirError(error));
  }
};

//POST - guardar resultado
export const createResultado = async (req, res, next) => {
  try {
    const nuevo = await resultadosService.crear(req.body);
    res.status(201).json(OK('Resultado de valuación guardado.', nuevo));
  } catch (error) {
    next(traducirError(error));
  }
};

//PUT - actualizar resultado (mismas validaciones que el POST)
export const updateResultado = async (req, res, next) => {
  try {
    const actualizado = await resultadosService.actualizar(req.params.id, req.body);
    if (!actualizado) {
      throw boom.notFound('No se encontró el resultado de valuación requerido.');
    }
    res.status(200).json(OK('Resultado de valuación actualizado.', actualizado));
  } catch (error) {
    next(traducirError(error));
  }
};

//DELETE - eliminar resultado
export const deleteResultado = async (req, res, next) => {
  try {
    const eliminado = await resultadosService.eliminar(req.params.id);
    if (!eliminado) {
      throw boom.notFound('No se encontró el resultado de valuación requerido.');
    }
    res.status(200).json(OK('Resultado de valuación eliminado.', eliminado));
  } catch (error) {
    next(traducirError(error));
  }
};
