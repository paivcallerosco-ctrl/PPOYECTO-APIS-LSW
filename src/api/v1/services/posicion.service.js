import Posicion from '../models/Posicion.js';
import boom from '@hapi/boom';
import mongoose from 'mongoose';

//GET LISTA (opcional: ?ticker=AAPL&estado=ABIERTA)
export const getPosicionesList = async (query) => {
  try {
    const filtro = {};
    if (query.ticker) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (query.estado) filtro.estado = String(query.estado).trim().toUpperCase();
    return await Posicion.find(filtro);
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
export const createPosicion = async (body) => {
  try {
    return await new Posicion(body).save();
  } catch (error) {
    if (error.name === 'ValidationError') {
      throw boom.badRequest(error.message);
    }
    throw boom.internal(error);
  }
};
