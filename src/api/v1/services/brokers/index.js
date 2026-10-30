// Fábrica de brokers. Hoy solo Alpaca; añadir aquí futuros adaptadores (IBKR, Tradier, …).
import boom from '@hapi/boom';
import * as alpaca from './alpaca.adapter.js';

const ADAPTADORES = { alpaca };

export const getBroker = (nombre = 'alpaca') => {
    const clave = String(nombre || 'alpaca').trim().toLowerCase();
    const adaptador = ADAPTADORES[clave];
    if (!adaptador) {
        throw boom.badRequest(`Broker no soportado: ${nombre}. Disponibles: ${Object.keys(ADAPTADORES).join(', ')}.`);
    }
    return adaptador;
};

export default { getBroker };
