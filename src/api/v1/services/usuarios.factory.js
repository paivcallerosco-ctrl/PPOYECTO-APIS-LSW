import usuariosServiceSupabase from './usuarios.service.js';
import UsuarioMongo from '../models/Usuario.js';
import bcrypt from 'bcryptjs';
import boom from '@hapi/boom';

// Adaptador de Mongo para que tenga las mismas funciones que el de Supabase
const usuariosServiceMongo = {
    listar: async () => await UsuarioMongo.find().select('-password'),
    obtener: async (id) => await UsuarioMongo.findById(id).select('-password'),
    crear: async (body) => {
        const hash = await bcrypt.hash(body.password, 10);
        return await UsuarioMongo.create({ ...body, password: hash });
    },
    actualizar: async (id, body) => {
        if (body.password) body.password = await bcrypt.hash(body.password, 10);
        return await UsuarioMongo.findByIdAndUpdate(id, body, { new: true }).select('-password');
    },
    eliminar: async (id) => await UsuarioMongo.findByIdAndDelete(id)
};

// La magia: Esta función lee lo que manda la PWA
export const getUsuarioService = (req) => {
    // La PWA mandará el header 'x-database: mongo' o 'x-database: supabase'
    const db = req.headers['x-database'] || 'supabase'; // Si no manda nada, usa Supa por defecto
    
    if (db.toLowerCase() === 'mongo') {
        return usuariosServiceMongo;
    }
    return usuariosServiceSupabase;
};