// =====================================================================================================
// ARCHIVO: services/cadenaOpciones.service.js  →  CRUD DE CADENAS DE OPCIONES GUARDADAS (MONGO)
// QUÉ HACE: listar, ver una, crear, reemplazar y borrar cadenas guardadas en la colección de Mongo.
// POR QUÉ: guardar una "foto" de la cadena permite repetir cálculos con los mismos datos.
// ERRORES: boom.badRequest = 400 (dato mal), boom.conflict = 409 (está en uso), boom.internal = 500 (falla inesperada).
// =====================================================================================================
//Options
import CadenaOpciones from '../models/CadenaOpciones.js';
import Posicion from '../models/Posicion.js';
import RatioSpread from '../models/ratioSpread.js';
import boom from '@hapi/boom';
import mongoose from 'mongoose';
import { validarObjectId } from './referencias.service.js';

//GET LISTA DE CADENAS
export const getCadenasList = async () => {
  try {
    return await CadenaOpciones.find();
  } catch (error) {
    throw boom.internal(error);
  }
};

//GET CADENA POR ID
// isValidObjectId: un id de Mongo son 24 caracteres hexadecimales; si no lo es, 400 antes de ir a la base.
export const getCadenaItem = async (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw boom.badRequest('El id proporcionado no es un ObjectId válido.');
  }
  try {
    return await CadenaOpciones.findById(id);
  } catch (error) {
    throw boom.internal(error);
  }
};

//POST (ADD) CADENA
export const createCadena = async (body) => {
  try {
    const nuevaCadena = new CadenaOpciones(body);
    return await nuevaCadena.save();
  } catch (error) {
    if (error.name === 'ValidationError') {
      throw boom.badRequest(error.message);
    }
    throw boom.internal(error);
  }
};

//PUT CADENA: reemplaza el documento completo y corre los validadores del esquema (null si no existe)
export const updateCadena = async (id, body) => {
  validarObjectId(id);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw boom.badRequest('El cuerpo debe ser un objeto JSON con la cadena completa.');
  }
  try {
    const cadena = await CadenaOpciones.findById(id);
    if (!cadena) return null;
    // overwrite reemplaza TODO el documento (por eso es PUT y no PATCH) y save() vuelve a correr las validaciones del modelo.
    cadena.overwrite(body);
    return await cadena.save();
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      throw boom.badRequest(error.message);
    }
    throw boom.internal(error);
  }
};

//DELETE CADENA: si alguna posición la referencia → 409 (null si no existe)
export const deleteCadena = async (id) => {
  validarObjectId(id);
  try {
    const cadena = await CadenaOpciones.findById(id);
    if (!cadena) return null;
    // Antes de borrar se revisa si alguna posición o ratio spread usa esta cadena (las dos consultas van en paralelo).
    const [enPosiciones, enRatioSpreads] = await Promise.all([
      Posicion.exists({ cadena_id: id }),
      RatioSpread.exists({ cadena_id: id }),
    ]);
    if (enPosiciones || enRatioSpreads) {
      throw boom.conflict('La cadena está referenciada por posiciones y no se puede eliminar.');
    }
    await cadena.deleteOne();
    return cadena;
  } catch (error) {
    if (error.isBoom) throw error;
    throw boom.internal(error);
  }
};
