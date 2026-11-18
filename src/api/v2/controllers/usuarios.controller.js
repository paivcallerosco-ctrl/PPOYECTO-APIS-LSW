import { getUsuarioService } from '../services/usuarios.factory.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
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
