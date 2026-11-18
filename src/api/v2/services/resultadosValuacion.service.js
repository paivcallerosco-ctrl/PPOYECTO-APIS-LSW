// =====================================================================================================
// ARCHIVO: services/resultadosValuacion.service.js  →  RESULTADOS DE VALUACIÓN (SUPABASE)
// QUÉ HACE: CRUD de precios teóricos ya calculados (Black-Scholes, Binomial, Monte Carlo) con sus griegas.
// =====================================================================================================
import { getSupabase } from '../../../config/supabase.config.js';
import boom from '@hapi/boom';
import { validarUuid } from './referencias.service.js';

const TABLA = 'resultados_valuacion';

// Solo estas columnas se aceptan al crear
// CAMPOS = lista blanca de columnas; NUMERICOS = las que deben ser número; OBLIGATORIOS = sin ellas → 400.
const CAMPOS = [
    'ticker', 'tipo', 'modelo', 'precio_subyacente', 'strike', 'fecha_vencimiento',
    'tasa_libre_riesgo', 'volatilidad', 'precio_teorico',
    'delta', 'gamma', 'theta', 'vega', 'rho', 'iv_calculada',
    'estrategia_id', 'cadena_id',
];

const NUMERICOS = [
    'precio_subyacente', 'strike', 'tasa_libre_riesgo', 'volatilidad', 'precio_teorico',
    'delta', 'gamma', 'theta', 'vega', 'rho', 'iv_calculada',
];

const OBLIGATORIOS = ['ticker', 'tipo', 'modelo', 'precio_subyacente', 'strike', 'precio_teorico'];

const filtrarCampos = (body = {}) =>
    Object.fromEntries(Object.entries(body).filter(([clave]) => CAMPOS.includes(clave)));

// Validaciones y normalización compartidas por POST y PUT
// prepararDatos: filtra, revisa obligatorios y números, y pone ticker/tipo/modelo en MAYÚSCULAS.
const prepararDatos = (body) => {
    const datos = filtrarCampos(body ?? {});

    const faltantes = OBLIGATORIOS.filter((c) => datos[c] === undefined || datos[c] === null || datos[c] === '');
    if (faltantes.length) {
        throw boom.badRequest(`Faltan campos obligatorios: ${faltantes.join(', ')}.`);
    }
    for (const campo of NUMERICOS) {
        if (datos[campo] !== undefined && datos[campo] !== null && !Number.isFinite(Number(datos[campo]))) {
            throw boom.badRequest(`El campo ${campo} debe ser numérico.`);
        }
    }
    datos.ticker = String(datos.ticker).trim().toUpperCase();
    datos.tipo = String(datos.tipo).toUpperCase();
    datos.modelo = String(datos.modelo).toUpperCase();
    return datos;
};

export default {
    // GET /resultados-valuacion  (opcional: ?ticker=AAPL&modelo=BINOMIAL&tipo=PUT)
    listar: async (query = {}) => {
        let consulta = getSupabase().from(TABLA).select('*').order('created_at', { ascending: false });
        if (query.ticker) consulta = consulta.eq('ticker', String(query.ticker).trim().toUpperCase());
        if (query.modelo) consulta = consulta.eq('modelo', String(query.modelo).trim().toUpperCase());
        if (query.tipo) consulta = consulta.eq('tipo', String(query.tipo).trim().toUpperCase());

        const { data, error } = await consulta;
        if (error) throw error;
        return data;
    },

    // GET /resultados-valuacion/:id
    obtener: async (id) => {
        const { data, error } = await getSupabase()
            .from(TABLA)
            .select('*')
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        return data; // null si no existe
    },

    // POST /resultados-valuacion
    crear: async (body) => {
        const datos = prepararDatos(body);
        const { data, error } = await getSupabase().from(TABLA).insert(datos).select().single();
        if (error) throw error;
        return data;
    },

    // Inserta varias filas en una sola operación (todas o ninguna). La usa /quant/valuar.
    crearVarios: async (filas) => {
        const datos = filas.map((fila) => prepararDatos(fila));
        const { data, error } = await getSupabase().from(TABLA).insert(datos).select();
        if (error) throw error;
        return data;
    },

    // PUT /resultados-valuacion/:id  (mismas validaciones que el POST; null si no existe)
    actualizar: async (id, body) => {
        validarUuid(id);
        const datos = prepararDatos(body);
        const { data, error } = await getSupabase()
            .from(TABLA)
            .update(datos)
            .eq('id', id)
            .select()
            .maybeSingle();
        if (error) throw error;
        return data;
    },

    // DELETE /resultados-valuacion/:id  (devuelve la fila eliminada; null si no existe)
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
