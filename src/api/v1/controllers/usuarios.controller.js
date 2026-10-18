import usuariosService from '../services/usuarios.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';

// Traduce los errores de Postgres/Supabase a errores HTTP claros
const traducirError = (error) => {
  if (error.isBoom) return error;
  if (error.code === '23505') return boom.conflict('Ya existe un usuario con ese email.');
  if (['23502', '23514', '22P02', 'PGRST204'].includes(error.code)) {
    return boom.badRequest(error.message);
  }
  return boom.internal(error.message);
};

//GET - todos los usuarios
export const getUsuariosList = async (req, res, next) => {
  try {
    const lista = await usuariosService.listar();
    res.status(200).json(OK('Usuarios obtenidos.', lista));
  } catch (error) {
    next(traducirError(error));
  }
};

//GET - un usuario por id
export const getUsuarioItem = async (req, res, next) => {
  try {
    const item = await usuariosService.obtener(req.params.id);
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
    const nuevo = await usuariosService.crear(req.body);
    res.status(201).json(OK('Usuario creado.', nuevo));
  } catch (error) {
    next(traducirError(error));
  }
};