// =====================================================================================================
// ARCHIVO: services/underlyings.service.js  →  EMPRESAS DEL SCREENER (SUBYACENTES, MONGO)
// QUÉ HACE: CRUD de las empresas dadas de alta (ticker, nombre, sector, activo) y carga masiva.
// =====================================================================================================
import mongoose from 'mongoose';
import boom from '@hapi/boom';
import Underlying from '../models/Underlying.js';
import { getBroker } from './brokers/index.js';

// normalizar: ticker en MAYÚSCULAS y sin espacios; solo acepta ticker, nombre, sector y activo.
const normalizar = (body = {}) => {
    const out = {};
    if (body.ticker !== undefined) out.ticker = String(body.ticker).trim().toUpperCase();
    if (body.nombre !== undefined) out.nombre = String(body.nombre).trim();
    if (body.sector !== undefined) out.sector = String(body.sector).trim();
    if (body.activo !== undefined) out.activo = Boolean(body.activo);
    return out;
};

const validarTicker = (t) => {
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    if (!/^[A-Z0-9.\-]{1,10}$/.test(t)) throw boom.badRequest(`ticker inválido: ${t}`);
};

const validarId = (id) => {
    if (!mongoose.isValidObjectId(id)) throw boom.badRequest('El id proporcionado no es un ObjectId válido.');
};

// listar: filtros opcionales; con ?spot=true agrega el precio actual de cada una (si el broker falla, spot = null).
export const listar = async (query = {}) => {
    try {
        const filtro = {};
        if (query.ticker) filtro.ticker = String(query.ticker).trim().toUpperCase();
        if (query.sector) filtro.sector = String(query.sector).trim();
        if (query.activo !== undefined) filtro.activo = query.activo === 'true' || query.activo === true;

        const items = await Underlying.find(filtro).sort({ ticker: 1 }).lean();

        if (String(query.spot) === 'true' && items.length) {
            try {
                const spots = await getBroker(query.broker).obtenerSpot(items.map((i) => i.ticker));
                return items.map((i) => ({ ...i, spot: spots[i.ticker] ?? null }));
            } catch {
                return items.map((i) => ({ ...i, spot: null }));
            }
        }
        return items;
    } catch (error) {
        if (error.isBoom) throw error;
        throw boom.internal(error);
    }
};

export const obtener = async (id) => {
    validarId(id);
    try { return await Underlying.findById(id); }
    catch (error) { throw boom.internal(error); }
};

export const crear = async (body) => {
    const datos = normalizar(body);
    validarTicker(datos.ticker);
    if (!datos.nombre) throw boom.badRequest('nombre es obligatorio.');
    try { return await Underlying.create(datos); }
    catch (error) {
        if (error.code === 11000) throw boom.conflict('Ya existe un underlying con ese ticker.');
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

// crearVarios: insertMany con ordered:false = si una falla, las demás sí se guardan (aunque la respuesta sea error). 11000 = ticker repetido → 409.
export const crearVarios = async (body) => {
    if (!Array.isArray(body) || body.length === 0) {
        throw boom.badRequest('El cuerpo debe ser un arreglo no vacío de underlyings.');
    }
    const datos = body.map(normalizar);
    datos.forEach((d) => { validarTicker(d.ticker); if (!d.nombre) throw boom.badRequest(`nombre es obligatorio (${d.ticker}).`); });
    try { return await Underlying.insertMany(datos, { ordered: false }); }
    catch (error) {
        if (error.code === 11000) throw boom.conflict('Hay tickers duplicados en la carga o que ya existen.');
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

export const actualizar = async (id, body) => {
    validarId(id);
    const datos = normalizar(body ?? {});
    if (!Object.keys(datos).length) throw boom.badRequest('No hay campos para actualizar.');
    if (datos.ticker) validarTicker(datos.ticker);
    try {
        return await Underlying.findByIdAndUpdate(id, datos, { new: true, runValidators: true });
    } catch (error) {
        if (error.code === 11000) throw boom.conflict('Ya existe un underlying con ese ticker.');
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

export const eliminar = async (id) => {
    validarId(id);
    try { return await Underlying.findByIdAndDelete(id); }
    catch (error) { throw boom.internal(error); }
};
