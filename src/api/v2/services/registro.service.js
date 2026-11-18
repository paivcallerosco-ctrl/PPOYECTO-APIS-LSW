// =====================================================================================================
// ARCHIVO: services/registro.service.js  →  CREAR CUENTA DESDE LA PWA
// QUÉ HACE: valida nombre/correo/contraseña, cifra la contraseña con bcrypt, guarda en Supabase o Mongo y regresa un token.
// =====================================================================================================
// POST /registro: crea una cuenta nueva desde la PWA (sin token) en Supabase o en MongoDB, según x-database.
// Mismas reglas que POST /usuarios; la contraseña se guarda cifrada con bcrypt (nunca en texto plano).
// Al terminar regresa un token, igual que POST /auth, para que la persona quede con sesión iniciada.
import bcrypt from 'bcryptjs';
import boom from '@hapi/boom';
import { getSupabase } from '../../../config/supabase.config.js';
import UsuarioMongo from '../models/usuario.js';
import { firmar } from './auth.service.js';

// Reglas [Equipo]: nombre de 2+ letras, correo con forma algo@algo.algo, contraseña de 6+ caracteres.
const validar = ({ nombre, email, password }) => {
    const n = String(nombre ?? '').trim();
    const e = String(email ?? '').trim().toLowerCase();
    const p = String(password ?? '');
    if (n.length < 2) throw boom.badRequest('Escribe tu nombre (mínimo 2 letras).');
    if (!/^\S+@\S+\.\S+$/.test(e)) throw boom.badRequest('El correo no tiene formato válido.');
    if (p.length < 6) throw boom.badRequest('La contraseña debe tener mínimo 6 caracteres.');
    return { nombre: n, email: e, password: p };
};

// 42501 = código de Postgres "sin permiso" (RLS = Row Level Security). Pasa si en el .env está la llave anon en vez de service_role.
const enSupabase = async ({ nombre, email, hash }) => {
    const db = getSupabase();
    const { data: existe, error: e1 } = await db.from('usuarios').select('id').eq('email', email).maybeSingle();
    if (e1) throw boom.badGateway(`No se pudo consultar Supabase: ${e1.message}`);
    if (existe) throw boom.conflict('Ya existe una cuenta con ese correo en Supabase.');
    const { data, error } = await db.from('usuarios').insert({ nombre, email, password_hash: hash }).select('id, nombre, email').single();
    if (error) {
        if (/row-level security|permission denied|42501/i.test(error.message)) {
            throw boom.badGateway('Supabase no deja crear usuarios con la llave del .env (RLS): usa la service_role key en SUPABASE_KEY.');
        }
        throw boom.badGateway(`No se pudo guardar en Supabase: ${error.message}`);
    }
    return { id: data.id, nombre: data.nombre, email: data.email };
};

const enMongo = async ({ nombre, email, hash }) => {
    try {
        if (await UsuarioMongo.exists({ email })) throw boom.conflict('Ya existe una cuenta con ese correo en MongoDB.');
        const u = await UsuarioMongo.create({ nombre, email, password: hash });
        return { id: String(u._id), nombre: u.nombre, email: u.email };
    } catch (error) {
        if (error.isBoom) throw error;
        if (error?.code === 11000) throw boom.conflict('Ya existe una cuenta con ese correo en MongoDB.');
        throw boom.badGateway('No se pudo guardar en MongoDB: revisa que la base esté conectada (CONNECTION_STRING en el .env).');
    }
};

// bcrypt.hash(password, 10): 10 = costo (2^10 rondas). Se guarda el hash, nunca la contraseña.
export const registrar = async (body = {}, baseDatos = 'supabase') => {
    const datos = validar(body);
    const hash = await bcrypt.hash(datos.password, 10);
    const usuario = await (baseDatos === 'mongo' ? enMongo : enSupabase)({ ...datos, hash });
    return { usuario, base_datos: baseDatos, token: firmar(usuario, baseDatos) };
};
