// =====================================================================================================
// ARCHIVO: controllers/estrategia.controller.js  →  CONTROLADOR DE CRUD DE ESTRATEGIAS (Supabase)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import estrategiasService from '../services/estrategias.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
// traducirError: pasa los códigos de error de PostgreSQL (Supabase) a errores HTTP entendibles:
//   23505 = valor repetido en un campo único → 409 Conflict;  23503 = otro registro lo usa (llave foránea) → 409;
//   23502 = falta un campo obligatorio, 23514 = no cumple una regla (check), 22P02 = formato inválido (ej. id que no es UUID),
//   PGRST204 = columna que no existe → 400 Bad Request;  cualquier otro → 500.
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
// GET /estrategias: todas las estrategias.
export const getEstrategiasList = async (req, res, next) => {
  try {
    const lista = await estrategiasService.listar();
    res.status(200).json(OK('Estrategias obtenidas.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - una estrategia por id
// GET /estrategias/:id: una estrategia; si no existe → 404.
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
// POST /estrategias: crea una (201).
export const createEstrategia = async (req, res, next) => {
  try {
    const nueva = await estrategiasService.crear(req.body);
    res.status(201).json(OK('Estrategia creada.', nueva));
  } catch (error) {
    next(traducirError(error));
  }
};

//PUT - actualizar estrategia (solo campos permitidos)
// PUT /estrategias/:id: actualiza solo los campos permitidos.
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
// DELETE /estrategias/:id: la borra (409 si otros registros la usan).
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
