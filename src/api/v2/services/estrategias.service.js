// =====================================================================================================
// ARCHIVO: services/estrategias.service.js  →  CATÁLOGO DE ESTRATEGIAS (SUPABASE)
// QUÉ HACE: CRUD de la tabla "estrategias" de Supabase (Postgres en la nube).
// CÓMO SE LEE: getSupabase().from(TABLA).select / insert / update / delete ... .eq('id', id)
//   = "en la tabla X, busca / mete / cambia / borra la fila donde id = ...".
//   maybeSingle() = regresa una fila o null; single() = exige exactamente una.
// =====================================================================================================
import { getSupabase } from '../../../config/supabase.config.js';
import boom from '@hapi/boom';
import { validarUuid } from './referencias.service.js';

const TABLA = 'estrategias';

// Solo estas columnas se aceptan al crear (ignora cualquier campo extra del body)
// CAMPOS: lista blanca. Si alguien manda otro campo (ej. id o created_at) se ignora, para que no lo pueda cambiar.
const CAMPOS = [
    'nombre',
    'descripcion',
    'fase',
    'tipo',
    'direccion',
    'num_piernas',
    'riesgo_max',
    'beneficio_max',
    'activa',
];

const filtrarCampos = (body = {}) =>
    Object.fromEntries(Object.entries(body).filter(([clave]) => CAMPOS.includes(clave)));

export default {
    // GET /estrategias
    listar: async () => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .select('*')
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data;
    },

    // GET /estrategias/:id
    obtener: async (id) => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .select('*')
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        return data; // null si no existe
    },

    // POST /estrategias
    crear: async (body) => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .insert(filtrarCampos(body))
            .select()
            .single();
        if (error) throw error;
        return data;
    },

    // PUT /estrategias/:id  (solo los campos permitidos; null si no existe)
    actualizar: async (id, body) => {
        validarUuid(id);
        const datos = filtrarCampos(body ?? {});
        if (Object.keys(datos).length === 0) {
            throw boom.badRequest(`No hay campos para actualizar. Campos permitidos: ${CAMPOS.join(', ')}.`);
        }
        const { data, error } = await getSupabase()
            .from(TABLA)
            .update(datos)
            .eq('id', id)
            .select()
            .maybeSingle();
        if (error) throw error;
        return data; // null si no existe
    },

    // DELETE /estrategias/:id  (devuelve la fila eliminada; null si no existe)
    eliminar: async (id) => {
        validarUuid(id);
        const { data, error } = await getSupabase()
            .from(TABLA)
            .delete()
            .eq('id', id)
            .select()
            .maybeSingle();
        if (error) throw error;
        return data;
    },
};
