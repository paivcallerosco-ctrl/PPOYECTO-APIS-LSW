import estrategiasService from '../services/estrategias.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (error.code === '23505') return boom.conflict('Ya existe una estrategia con ese nombre.');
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