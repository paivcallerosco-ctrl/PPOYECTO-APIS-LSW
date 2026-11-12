// Fábrica de brokers: Alpaca (paper) y Webull (Fase 7).
// Qué broker se usa: la cabecera x-broker de la petición si viene; si no, el nombre que pida el servicio; si no, Alpaca.
// Con x-mode: offline no se consulta a ningún broker: cualquier llamada responde 409.
import boom from '@hapi/boom';
import * as alpaca from './alpaca.adapter.js';
import * as webull from './webull.adapter.js';
import { obtenerContexto } from '../../../../middlewares/contexto.middleware.js';

const ADAPTADORES = { alpaca, webull };

// Adaptador que no deja salir ninguna llamada al broker (modo offline)
const sinConexion = new Proxy({}, {
    get: (_obj, metodo) => (typeof metodo !== 'string' || metodo === 'then' ? undefined : async () => {
        throw boom.conflict(
            `x-mode: offline → solo se lee la base local, y esta ruta necesita consultar al broker (${String(metodo)}). `
            + 'Quita la cabecera x-mode o usa x-mode: online.'
        );
    }), // "then" no se intercepta: así el adaptador no parece una promesa si alguien lo regresa con await
});

export const getBroker = (nombre = 'alpaca') => {
    const ctx = obtenerContexto();
    if (ctx.mode === 'offline') return sinConexion;
    const pedido = ctx.broker ?? nombre ?? 'alpaca';
    const clave = String(pedido || 'alpaca').trim().toLowerCase();
    const adaptador = ADAPTADORES[clave];
    if (!adaptador) {
        throw boom.badRequest(`Broker no soportado: ${pedido}. Disponibles: ${Object.keys(ADAPTADORES).join(', ')}.`);
    }
    return adaptador;
};

export default { getBroker };
