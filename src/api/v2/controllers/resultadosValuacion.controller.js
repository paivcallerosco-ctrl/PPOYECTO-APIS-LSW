// =====================================================================================================
// ARCHIVO: controllers/resultadosValuacion.controller.js  →  CONTROLADOR DE CRUD DE RESULTADOS DE VALUACIÓN (Supabase)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import resultadosService from '../services/resultadosValuacion.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
// traducirError: pasa los códigos de error de PostgreSQL (Supabase) a errores HTTP entendibles:
//   23505 = valor repetido en un campo único → 409 Conflict;  23503 = otro registro lo usa (llave foránea) → 409;
//   23502 = falta un campo obligatorio, 23514 = no cumple una regla (check), 22P02 = formato inválido (ej. id que no es UUID),
//   PGRST204 = columna que no existe → 400 Bad Request;  cualquier otro → 500.
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (['23502', '23503', '23514', '22P02', 'PGRST204'].includes(error.code)) {
    return boom.badRequest(error.message);
  }
  return boom.internal(error.message);
};

//GET - todos los resultados
// GET: todos los resultados.
export const getResultadosList = async (req, res, next) => {
  try {
    const lista = await resultadosService.listar(req.query);
    res.status(200).json(OK('Resultados de valuación obtenidos.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - un resultado por id
// GET /:id: uno; si no existe → 404.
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
// POST: guarda uno (201).
export const createResultado = async (req, res, next) => {
  try {
    const nuevo = await resultadosService.crear(req.body);
    res.status(201).json(OK('Resultado de valuación guardado.', nuevo));
  } catch (error) {
    next(traducirError(error));
  }
};

//PUT - actualizar resultado (mismas validaciones que el POST)
// PUT /:id: lo actualiza con las mismas reglas del POST.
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
// DELETE /:id: lo borra.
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
