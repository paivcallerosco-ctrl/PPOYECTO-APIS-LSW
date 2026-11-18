// =====================================================================================================
// ARCHIVO: services/referencias.service.js  →  VALIDAR IDS Y REFERENCIAS
// QUÉ HACE: revisa que un id tenga el formato correcto y que lo que apunta exista de verdad.
// POR QUÉ: usamos dos bases: Supabase (Postgres) usa UUID y Mongo usa ObjectId; cada uno tiene su forma.
// =====================================================================================================
import boom from '@hapi/boom';
import { getSupabase } from '../../../config/supabase.config.js';
import CadenaOpciones from '../models/CadenaOpciones.js';

// UUID = 8-4-4-4-12 caracteres hexadecimales (ej. 3f2a1b9c-....). OBJECT_ID de Mongo = 24 hexadecimales.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_ID = /^[0-9a-f]{24}$/i;

export const esUuid = (v) => typeof v === 'string' && UUID.test(v);
export const esObjectId = (v) => typeof v === 'string' && OBJECT_ID.test(v);

// id inválido → 400
export const validarUuid = (id, nombre = 'El id') => {
    if (!esUuid(id)) throw boom.badRequest(`${nombre} proporcionado no es un UUID válido.`);
};
export const validarObjectId = (id, nombre = 'El id') => {
    if (!esObjectId(id)) throw boom.badRequest(`${nombre} proporcionado no es un ObjectId válido.`);
};

const presente = (v) => v !== undefined && v !== null && v !== '';

const existeEnSupabase = async (tabla, id) => {
    // getSupabase() lanza 503 si Supabase no está configurado
    const { data, error } = await getSupabase().from(tabla).select('id').eq('id', id).maybeSingle();
    if (error) throw boom.internal(error.message);
    return Boolean(data);
};

// Valida que los ids referenciados existan. Solo consulta lo que venga en la entrada.
//  - estrategia_id (UUID) → tabla estrategias (Supabase)
//  - usuario_id    (UUID) → tabla usuarios (Supabase)
//  - cadena_id     (ObjectId) → colección cadenas_opciones (Mongo)
// No existe → 400. Supabase sin configurar → 503.
// Primero se revisa el formato (no cuesta nada) y solo después se pregunta a las bases (eso sí cuesta).
export const validarReferencias = async ({ estrategia_id, cadena_id, usuario_id } = {}) => {
    // 1) formatos (barato, sin tocar bases de datos)
    if (presente(estrategia_id)) validarUuid(estrategia_id, 'estrategia_id');
    if (presente(usuario_id)) validarUuid(usuario_id, 'usuario_id');
    if (presente(cadena_id)) validarObjectId(String(cadena_id), 'cadena_id');

    // 2) existencia
    if (presente(estrategia_id) && !(await existeEnSupabase('estrategias', estrategia_id))) {
        throw boom.badRequest('estrategia_id no existe en estrategias.');
    }
    if (presente(usuario_id) && !(await existeEnSupabase('usuarios', usuario_id))) {
        throw boom.badRequest('usuario_id no existe en usuarios.');
    }
    if (presente(cadena_id) && !(await CadenaOpciones.exists({ _id: cadena_id }))) {
        throw boom.badRequest('cadena_id no existe en cadenas_opciones.');
    }
};
