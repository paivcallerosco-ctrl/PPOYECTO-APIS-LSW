// =====================================================================================================
// ARCHIVO: services/auth.service.js  →  LOGIN Y TOKEN JWT
// QUÉ HACE: revisa correo + contraseña y, si coinciden, entrega un token JWT ("credencial" firmada).
// POR QUÉ: así las rutas que mandan órdenes o cambian datos saben quién eres sin pedir la contraseña cada vez.
// PIEZAS: bcrypt = compara la contraseña contra su hash (nunca se guarda la contraseña en claro);
//         jwt = crea y revisa el token; boom = crea errores HTTP (401, 400, 502, 503).
// =====================================================================================================
// Autenticación (Fase 7): POST /auth recibe email y password, los compara con bcrypt contra los usuarios de Supabase
// (o de MongoDB con x-database: mongo) y regresa un token JWT. Las rutas que mandan órdenes o cambian datos piden
// ese token en la cabecera Authorization: Bearer <token> (ver middlewares/auth.middleware.js).
import boom from '@hapi/boom';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import config from '../../../config/config.js';
import { getSupabase } from '../../../config/supabase.config.js';
import UsuarioMongo from '../models/usuario.js';

// HS256 = HMAC con SHA-256: firma con una sola clave secreta (JWT_SECRET). Es el algoritmo estándar de JWT (RFC 7519).
const ALGORITMO = 'HS256';
// Hash de relleno: si el email no existe se compara igual contra algo, para que la respuesta tarde lo mismo
// y no se pueda adivinar qué emails están registrados midiendo el tiempo.
// El 10 es el "costo" de bcrypt: 2^10 = 1,024 rondas. Es el valor por defecto recomendado (lento a propósito para frenar ataques).
const HASH_RELLENO = bcrypt.hashSync('relleno-que-nunca-coincide', 10);

// secreto: sin JWT_SECRET en el .env no se puede firmar → 503 (servicio no disponible) con un mensaje claro.
const secreto = () => {
    if (!config.JWT_SECRET) {
        throw boom.serverUnavailable('La autenticación no está configurada: falta JWT_SECRET en el .env del servidor.');
    }
    return config.JWT_SECRET;
};

// Busca el usuario con su hash. null si no existe.
const buscarUsuario = async (email, baseDatos) => {
    if (baseDatos === 'mongo') {
        const u = await UsuarioMongo.findOne({ email }).lean();
        return u ? { id: String(u._id), nombre: u.nombre, email: u.email, hash: u.password } : null;
    }
    const { data, error } = await getSupabase()
        .from('usuarios')
        .select('id, nombre, email, password_hash')
        .eq('email', email)
        .maybeSingle();
    if (error) throw boom.badGateway(`No se pudo consultar Supabase: ${error.message}`);
    return data ? { id: data.id, nombre: data.nombre, email: data.email, hash: data.password_hash } : null;
};

// firmar: arma el token. Dentro lleva sub (id del usuario), email, nombre y db (supabase o mongo).
//   expiresIn sale del .env (JWT_EXPIRA); cuando pasa ese tiempo el token deja de servir.
export const firmar = (usuario, baseDatos = 'supabase') => jwt.sign(
    { sub: String(usuario.id), email: usuario.email, nombre: usuario.nombre, db: baseDatos },
    secreto(),
    { algorithm: ALGORITMO, expiresIn: config.JWT_EXPIRA },
);

// Regresa el contenido del token o lanza 401
export const verificar = (token) => {
    const clave = secreto();
    try {
        return jwt.verify(token, clave, { algorithms: [ALGORITMO] });
    } catch (error) {
        const motivo = error.name === 'TokenExpiredError' ? 'El token ya venció: vuelve a iniciar sesión con POST /auth.' : 'Token inválido.';
        throw boom.unauthorized(motivo); // sin 'Bearer': boom no acepta acentos en esa cabecera
    }
};

// POST /auth
// login: 1) normaliza el correo (sin espacios, minúsculas), 2) busca el usuario, 3) compara con bcrypt, 4) firma el token.
export const login = async ({ email, password } = {}, baseDatos = 'supabase') => {
    secreto(); // sin JWT_SECRET no tiene caso revisar la contraseña
    const correo = String(email ?? '').trim().toLowerCase();
    if (!correo || !presentePassword(password)) throw boom.badRequest('email y password son obligatorios.');

    const usuario = await buscarUsuario(correo, baseDatos);
    // Si el usuario no existe se compara contra HASH_RELLENO: así tarda lo mismo y no se puede adivinar qué correos existen.
    const coincide = await bcrypt.compare(String(password), usuario?.hash || HASH_RELLENO);
    if (!usuario || !coincide) throw boom.unauthorized('Email o password incorrectos.');

    const token = firmar(usuario, baseDatos);
    const { exp } = jwt.decode(token);
    return {
        token,
        tipo: 'Bearer',
        // exp viene en SEGUNDOS (estándar JWT) y Date usa milisegundos → × 1000.
        expira_en: new Date(exp * 1000).toISOString(),
        usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email },
        uso: 'Manda la cabecera Authorization: Bearer <token> en las rutas que mandan órdenes o cambian datos.',
    };
};

// presentePassword: true si mandaron algo (no undefined, null ni texto vacío).
const presentePassword = (p) => p !== undefined && p !== null && String(p) !== '';
