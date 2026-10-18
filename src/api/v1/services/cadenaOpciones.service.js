//Options
import CadenaOpciones from '../models/CadenaOpciones';
import boom from '@hapi/boom';
import mongoose from 'mongoose';

//GET LISTA DE CADENAS
export const getCadenasList = async () => {
  try {
    return await CadenaOpciones.find();
  } catch (error) {
    throw boom.internal(error);
  }
};

//GET CADENA POR ID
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