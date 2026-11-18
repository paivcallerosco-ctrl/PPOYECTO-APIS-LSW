// =====================================================================================================
// ARCHIVO: controllers/usuarios.controller.js  →  CONTROLADOR DE CRUD DE USUARIOS
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { getUsuarioService } from '../services/usuarios.factory.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
// traducirError: pasa los códigos de error de PostgreSQL (Supabase) a errores HTTP entendibles:
//   23505 = valor repetido en un campo único → 409 Conflict;  23503 = otro registro lo usa (llave foránea) → 409;
//   23502 = falta un campo obligatorio, 23514 = no cumple una regla (check), 22P02 = formato inválido (ej. id que no es UUID),
//   PGRST204 = columna que no existe → 400 Bad Request;  cualquier otro → 500.
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (error.code === '23505' || error.code === 11000) return boom.conflict('Ya existe un usuario con ese email.');
  if (error.code === '23503') return boom.conflict('El usuario está referenciado por otros registros y no se puede eliminar.');
  if (['23502', '23514', '22P02', 'PGRST204'].includes(error.code)) {
    return boom.badRequest(error.message);
  }
  return boom.internal(error.message);
};

//GET - todos los usuarios
// GET /usuarios: todos. getUsuarioService escoge Supabase o Mongo según la cabecera x-database.
export const getUsuariosList = async (req, res, next) => {
  try {
    const service = getUsuarioService(req); // <-- Elige la BD
    const lista = await service.listar();
    res.status(200).json(OK('Usuarios obtenidos.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - un usuario por id
// GET /usuarios/:id: uno; si no existe → 404.
export const getUsuarioItem = async (req, res, next) => {
  try {
    const service = getUsuarioService(req); // <-- Elige la BD
    const item = await service.obtener(req.params.id);
    if (!item) {
      throw boom.notFound('No se encontró el usuario requerido.');
    }
    res.status(200).json(OK('Usuario obtenido.', item));
  } catch (error) {
    next(traducirError(error));
  }
};

//POST - crear usuario
// POST /usuarios: crea uno (201).
export const createUsuario = async (req, res, next) => {
  try {
    const service = getUsuarioService(req); // <-- Elige la BD
    const nuevo = await service.crear(req.body);
    res.status(201).json(OK('Usuario creado.', nuevo));
  } catch (error) {
    next(traducirError(error));
  }
};

//PUT - actualizar usuario
// PUT /usuarios/:id: lo actualiza.
export const updateUsuario = async (req, res, next) => {
  try {
    const service = getUsuarioService(req); // <-- Elige la BD
    const actualizado = await service.actualizar(req.params.id, req.body);
    if (!actualizado) {
      throw boom.notFound('No se encontró el usuario requerido.');
    }
    res.status(200).json(OK('Usuario actualizado.', actualizado));
  } catch (error) {
    next(traducirError(error));
  }
};

//DELETE - eliminar usuario
// DELETE /usuarios/:id: lo borra.
export const deleteUsuario = async (req, res, next) => {
  try {
    const service = getUsuarioService(req); // <-- Elige la BD
    const eliminado = await service.eliminar(req.params.id);
    if (!eliminado) {
      throw boom.notFound('No se encontró el usuario requerido.');
    }
    res.status(200).json(OK('Usuario eliminado.', eliminado));
  } catch (error) {
    next(traducirError(error));
  }
};
