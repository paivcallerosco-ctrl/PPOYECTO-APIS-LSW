// =====================================================================================================
// ARCHIVO: services/usuarios.factory.js  →  ESCOGER LA BASE DE USUARIOS (FÁBRICA)
// QUÉ HACE: según la cabecera x-database regresa el servicio de Supabase (por defecto) o el de Mongo.
// POR QUÉ: los dos tienen las mismas funciones (listar, obtener, crear, actualizar, eliminar), así el controlador no cambia.
// .select('-password') = trae todo MENOS el campo password.
// =====================================================================================================
import usuariosServiceSupabase from './usuarios.service.js';
import UsuarioMongo from '../models/usuario.js'; // Con U mayúscula
import bcrypt from 'bcryptjs';
import boom from '@hapi/boom';

const usuariosServiceMongo = {
    listar: async () => await UsuarioMongo.find().select('-password'),
    obtener: async (id) => await UsuarioMongo.findById(id).select('-password'),
    crear: async (body) => {
        const { nombre, email, password } = body;
        if (!nombre || !email || !password) throw boom.badRequest('nombre, email y password son obligatorios.');
        const hash = await bcrypt.hash(password, 10);
        const nuevo = await UsuarioMongo.create({ nombre, email, password: hash });
        return nuevo.toObject({ transform: (doc, ret) => { delete ret.password; return ret; } });
    },
    actualizar: async (id, body) => {
        const cambios = { ...body };
        if (cambios.password) cambios.password = await bcrypt.hash(cambios.password, 10);
        return await UsuarioMongo.findByIdAndUpdate(id, cambios, { new: true }).select('-password');
    },
    eliminar: async (id) => await UsuarioMongo.findByIdAndDelete(id).select('-password')
};

export const getUsuarioService = (req) => {
    const db = req.headers['x-database'] || 'supabase'; 
    if (db.toLowerCase() === 'mongo') return usuariosServiceMongo;
    return usuariosServiceSupabase;
};