import Posicion from '../models/Posicion.js';
import boom from '@hapi/boom';
import mongoose from 'mongoose';
import { validarReferencias } from './referencias.service.js';

const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAX = 200;
const presente = (v) => v !== undefined && v !== null && v !== '';

//GET LISTA (opcional: ?ticker=AAPL&estado=ABIERTA&estrategia_id=&limite=50&pagina=1)
export const getPosicionesList = async (query = {}) => {
  const filtro = {};
  if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
  if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
  if (presente(query.estrategia_id)) filtro.estrategia_id = String(query.estrategia_id).trim();
  const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || LIMITE_POR_DEFECTO, 1), LIMITE_MAX);
  const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);

  try {
    const [total, items] = await Promise.all([
      Posicion.countDocuments(filtro),
      Posicion.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);
    return { total, pagina, limite, items };
  } catch (error) {
    throw boom.internal(error);
  }
};

//GET POR ID
export const getPosicionItem = async (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw boom.badRequest('El id proporcionado no es un ObjectId válido.');
  }
  try {
    return await Posicion.findById(id);
  } catch (error) {
    throw boom.internal(error);
  }
};

//POST (ADD)
export const createPosicion = async (body = {}) => {
  // estrategia_id (Supabase) y cadena_id (Mongo) deben existir si vienen
  await validarReferencias({ estrategia_id: body.estrategia_id, cadena_id: body.cadena_id });
  try {
    return await new Posicion(body).save();
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      throw boom.badRequest(error.message);
    }
    throw boom.internal(error);
  }
};