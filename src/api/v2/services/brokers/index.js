// =====================================================================================================
// ARCHIVO: services/brokers/index.js  →  "FÁBRICA" QUE ESCOGE EL BROKER (ALPACA, WEBULL O IBKR)
// QUÉ HACE: todos los servicios piden el broker aquí y no saben cuál es; así un mismo servicio funciona con los 3.
// POR QUÉ: patrón "adaptador": cada broker se "traduce" a la misma forma (la de Alpaca) en su propio archivo.
// VARIABLES: ctx = el contexto de la petición (cabeceras x-broker y x-mode); clave = nombre del broker en minúsculas.
// =====================================================================================================
// Fábrica de brokers: Alpaca (paper), Webull e Interactive Brokers (Fase 7).
// Qué broker se usa: la cabecera x-broker de la petición si viene; si no, el nombre que pida el servicio; si no, Alpaca.
// Con x-mode: offline no se consulta a ningún broker: cualquier llamada responde 409.
import boom from '@hapi/boom';
import * as alpaca from './alpaca.adapter.js';
import * as webull from './webull.adapter.js';
import * as ibkr from './ibkr.adapter.js';
import { obtenerContexto } from '../../../../middlewares/contexto.middleware.js';
import { conCadenaCompleta } from './cadenaCompleta.js';

const ADAPTADORES = { alpaca, webull, ibkr };

// Adaptador que no deja salir ninguna llamada al broker (modo offline)
// sinConexion: un Proxy (objeto "comodín") que responde 409 a CUALQUIER función que le pidan. Se usa con x-mode: offline.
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

// Mismo broker que getBroker, pero con la cadena de opciones COMPLETA: los contratos sin bid/ask o sin griegas
// (mercado cerrado, plan sin datos de opciones) llegan con precio teórico marcado estimado (ver cadenaCompleta.js).
// Lo usan los recomendadores y la cadena de la gráfica; las órdenes usan getBroker / getBrokerDeOrden tal cual.
// getBrokerDatos: igual que getBroker pero con la cadena completada con precios teóricos (ver cadenaCompleta.js).
export const getBrokerDatos = (nombre = 'alpaca') => {
    const adaptador = getBroker(nombre);
    const ctx = obtenerContexto();
    if (ctx.mode === 'offline') return adaptador;
    const clave = String(ctx.broker ?? nombre ?? 'alpaca').trim().toLowerCase();
    return conCadenaCompleta(adaptador, clave);
};

// Broker de una orden YA mandada: el que quedó guardado en la posición (broker.nombre), no la cabecera.
// Así /seguimiento, /cerrar y /rolar van siempre al broker donde se abrió, aunque no se mande x-broker.
// Si la cabecera pide OTRO broker → 409 (para no consultar la orden en el broker equivocado).
// Posiciones viejas sin nombre → como antes (cabecera o Alpaca).
export const getBrokerDeOrden = (guardado) => {
    const ctx = obtenerContexto();
    if (ctx.mode === 'offline') return sinConexion;
    const clave = String(guardado ?? '').trim().toLowerCase();
    if (!clave) return getBroker('alpaca');
    if (!ADAPTADORES[clave]) throw boom.badRequest(`La posición tiene un broker desconocido: ${guardado}.`);
    if (ctx.broker && ctx.broker !== clave) {
        throw boom.conflict(`Esta orden se mandó a ${clave} y la cabecera pide ${ctx.broker}. Quita x-broker o usa x-broker: ${clave}.`);
    }
    return ADAPTADORES[clave];
};

// Nombre que se guarda en broker.nombre al mandar una orden nueva (ALPACA, WEBULL o IBKR)
export const nombreParaGuardar = (nombre = 'alpaca') => {
    const ctx = obtenerContexto();
    return String(ctx.broker ?? nombre ?? 'alpaca').trim().toUpperCase();
};

// Nombre del broker que de verdad atiende la petición (la cabecera x-broker gana), para mostrarlo en las respuestas
export const nombreBroker = (nombre = 'alpaca') => {
    const ctx = obtenerContexto();
    return String(ctx.broker ?? nombre ?? 'alpaca').trim().toLowerCase();
};

// Nombre del broker para mostrarlo en textos y mensajes ("Alpaca", "Webull", "IBKR"); la cabecera x-broker gana.
const ETIQUETAS = { alpaca: 'Alpaca', webull: 'Webull', ibkr: 'IBKR' };
export const etiquetaBroker = (nombre = 'alpaca') => {
    const clave = nombreBroker(nombre);
    return ETIQUETAS[clave] ?? clave;
};

export default { getBroker, getBrokerDeOrden, nombreBroker, nombreParaGuardar, etiquetaBroker };
