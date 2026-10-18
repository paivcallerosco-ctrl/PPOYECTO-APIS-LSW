import { createClient } from '@supabase/supabase-js';
import boom from '@hapi/boom';
import config from './config.js';

// Cliente único de Supabase compartido por todos los services.
// Se crea la primera vez que se usa; si faltan las credenciales responde 503.
let cliente = null;

export const getSupabase = () => {
    if (!config.SUPABASE_URL || !config.SUPABASE_KEY) {
        throw boom.serverUnavailable('Supabase no está configurado: faltan SUPABASE_URL o SUPABASE_KEY.');
    }
    if (!cliente) cliente = createClient(config.SUPABASE_URL, config.SUPABASE_KEY);
    return cliente;
};
