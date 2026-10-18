import { getSupabase } from '../../../config/supabase.config.js';
import bcrypt from 'bcryptjs';
import boom from '@hapi/boom';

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
};
