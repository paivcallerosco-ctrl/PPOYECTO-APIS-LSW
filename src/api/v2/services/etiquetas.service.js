import mongoose from 'mongoose';
import boom from '@hapi/boom';
import Etiqueta from '../models/Etiqueta.js';

// Nunca debe contener material sensible
const PROHIBIDAS = /(password|passwd|secret|token|api[_-]?key|private[_-]?key|contrase|llave|credencial)/i;

const validarContenido = (clave, valor) => {
    const texto = `${clave ?? ''} ${JSON.stringify(valor ?? '')}`;
    if (PROHIBIDAS.test(texto)) {
        throw boom.badRequest('Las etiquetas no pueden contener llaves, contraseñas, secretos, tokens ni credenciales.');
    }
};

const normalizar = (body = {}) => {
    const out = {};
    if (body.clave !== undefined) out.clave = String(body.clave).trim();
    if (body.valor !== undefined) out.valor = body.valor;
    if (body.descripcion !== undefined) out.descripcion = String(body.descripcion).trim();
    return out;
};

const validarId = (id) => {
    if (!mongoose.isValidObjectId(id)) throw boom.badRequest('El id proporcionado no es un ObjectId válido.');
};

export const listar = async () => {
    try { return await Etiqueta.find().sort({ clave: 1 }).lean(); }
    catch (error) { throw boom.internal(error); }
};

export const obtener = async (id) => {
    validarId(id);
    try { return await Etiqueta.findById(id); }
    catch (error) { throw boom.internal(error); }
};

export const obtenerPorClave = async (clave) => {
    try { return await Etiqueta.findOne({ clave: String(clave).trim() }); }
    catch (error) { throw boom.internal(error); }
};

export const crear = async (body) => {
    const datos = normalizar(body);
    if (!datos.clave) throw boom.badRequest('clave es obligatoria.');
    if (datos.valor === undefined) throw boom.badRequest('valor es obligatorio.');
    validarContenido(datos.clave, datos.valor);
    try { return await Etiqueta.create(datos); }
    catch (error) {
        if (error.code === 11000) throw boom.conflict('Ya existe una etiqueta con esa clave.');
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

export const actualizar = async (id, body) => {
    validarId(id);
    const datos = normalizar(body ?? {});
    if (!Object.keys(datos).length) throw boom.badRequest('No hay campos para actualizar.');
    validarContenido(datos.clave ?? '', datos.valor ?? '');
    try {
        return await Etiqueta.findByIdAndUpdate(id, datos, { new: true, runValidators: true });
    } catch (error) {
        if (error.code === 11000) throw boom.conflict('Ya existe una etiqueta con esa clave.');
        if (error.name === 'ValidationError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

export const eliminar = async (id) => {
    validarId(id);
    try { return await Etiqueta.findByIdAndDelete(id); }
    catch (error) { throw boom.internal(error); }
};
