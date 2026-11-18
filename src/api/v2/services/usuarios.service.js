// =====================================================================================================
// ARCHIVO: services/usuarios.service.js  →  CRUD DE USUARIOS EN SUPABASE
// QUÉ HACE: listar, ver, crear, actualizar y borrar usuarios. La contraseña se guarda como hash bcrypt (costo 10).
// SEGURIDAD: COLUMNAS nunca incluye password_hash, así el hash jamás sale en una respuesta.
// =====================================================================================================
import { getSupabase } from '../../../config/supabase.config.js';
import bcrypt from 'bcryptjs';
import boom from '@hapi/boom';
import { validarUuid } from './referencias.service.js';

const TABLA = 'usuarios';
// Columnas seguras: NO incluye password_hash
const COLUMNAS = 'id, nombre, email, created_at, updated_at';

export default {
    // GET /usuarios
    listar: async () => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .select(COLUMNAS)
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data;
    },

    // GET /usuarios/:id
    obtener: async (id) => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .select(COLUMNAS)
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        return data; // null si no existe
    },

    // POST /usuarios
    crear: async ({ nombre, email, password } = {}) => {
        if (!nombre || !email || !password) {
            throw boom.badRequest('nombre, email y password son obligatorios.');
        }
        if (!/^\S+@\S+\.\S+$/.test(email)) {
            throw boom.badRequest('El email no tiene un formato válido.');
        }
        if (String(password).length < 6) {
            throw boom.badRequest('El password debe tener al menos 6 caracteres.');
        }

        const password_hash = await bcrypt.hash(String(password), 10);
        const { data, error } = await getSupabase()
            .from(TABLA)
            .insert({ nombre, email: email.trim().toLowerCase(), password_hash })
            .select(COLUMNAS)
            .single();
        if (error) throw error;
        return data;
    },

    // PUT /usuarios/:id  (nombre, email y/o password; si viene password se vuelve a cifrar)
    // Nunca devuelve password_hash. null si no existe.
    actualizar: async (id, body) => {
        validarUuid(id);
        const { nombre, email, password } = body ?? {};
        const cambios = {};

        if (nombre !== undefined) {
            if (!String(nombre).trim()) throw boom.badRequest('El nombre no puede estar vacío.');
            cambios.nombre = nombre;
        }
        if (email !== undefined) {
            if (!/^\S+@\S+\.\S+$/.test(String(email))) throw boom.badRequest('El email no tiene un formato válido.');
            cambios.email = String(email).trim().toLowerCase();
        }
        if (password !== undefined) {
            if (String(password).length < 6) throw boom.badRequest('El password debe tener al menos 6 caracteres.');
            cambios.password_hash = await bcrypt.hash(String(password), 10);
        }
        if (Object.keys(cambios).length === 0) {
            throw boom.badRequest('No hay campos para actualizar. Campos permitidos: nombre, email, password.');
        }
        cambios.updated_at = new Date().toISOString();

        const { data, error } = await getSupabase()
            .from(TABLA)
            .update(cambios)
            .eq('id', id)
            .select(COLUMNAS)
            .maybeSingle();
        if (error) throw error;
        return data;
    },

    // DELETE /usuarios/:id  (devuelve el usuario eliminado sin password_hash; null si no existe)
    eliminar: async (id) => {
        validarUuid(id);
        const { data, error } = await getSupabase()
            .from(TABLA)
            .delete()
            .eq('id', id)
            .select(COLUMNAS)
            .maybeSingle();
        if (error) throw error;
        return data;
    },
};
