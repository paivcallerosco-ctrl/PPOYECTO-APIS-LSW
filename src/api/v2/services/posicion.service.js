// =====================================================================================================
// ARCHIVO: services/posicion.service.js  →  POSICIONES (SOLO LECTURA)
// QUÉ HACE: lista posiciones con filtros (ticker, estado, estrategia) y paginación, o trae una por id.
// =====================================================================================================
import Posicion from '../models/Posicion.js';
import boom from '@hapi/boom';
import mongoose from 'mongoose';

// 50 por página por defecto y máximo 200 [Equipo]: para no mandar miles de documentos de golpe.
const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAX = 200;
const presente = (v) => v !== undefined && v !== null && v !== '';

//GET LISTA (opcional: ?ticker=AAPL&estado=ABIERTA&estrategia_id=&limite=50&pagina=1)
export const getPosicionesList = async (query = {}) => {
  const filtro = {};
  if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
  if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
  if (presente(query.estrategia_id)) filtro.estrategia_id = String(query.estrategia_id).trim();
  // limite = entre 1 y 200; pagina mínimo 1. skip = (pagina − 1) × limite (ej. página 3 de 50 → se brincan 100).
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