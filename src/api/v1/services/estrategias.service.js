import { getSupabase } from '../../../config/supabase.config.js';

const TABLA = 'estrategias';

// Solo estas columnas se aceptan al crear (ignora cualquier campo extra del body)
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
};
