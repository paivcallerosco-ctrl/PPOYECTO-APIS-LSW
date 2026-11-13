// Contexto de cada petición (Fase 7): cabeceras x-broker, x-mode y x-database.
//   x-broker:   alpaca (por defecto) | webull | ibkr → qué broker usan las rutas que consultan o mandan órdenes
//   x-mode:     online (por defecto) | offline → offline = solo la base local; las rutas que necesitan al broker
//                                                 responden 409 (y /underlyings?spot=true regresa spot null)
//   x-database: supabase (por defecto) | mongo → qué base usan /usuarios y /auth
// Se guarda con AsyncLocalStorage: así getBroker() lo lee sin tener que pasar req por todos los servicios.
import { AsyncLocalStorage } from 'node:async_hooks';
import { FAIL } from './resp.handler.js';

const almacen = new AsyncLocalStorage();

const PERMITIDOS = {
    'x-broker': ['alpaca', 'webull', 'ibkr'],
    'x-mode': ['online', 'offline'],
    'x-database': ['supabase', 'mongo'],
};

// El contexto de la petición actual ({} fuera de una petición, por ejemplo en las pruebas de servicios)
export const obtenerContexto = () => almacen.getStore() ?? {};

// Para pruebas y scripts: corre fn con un contexto dado
export const conContexto = (ctx, fn) => almacen.run(ctx, fn);

export const contexto = (req, res, next) => {
    const ctx = {};
    for (const [cabecera, valores] of Object.entries(PERMITIDOS)) {
        const crudo = req.headers[cabecera];
        if (crudo === undefined || crudo === '') continue;
        const valor = String(crudo).trim().toLowerCase();
        if (!valores.includes(valor)) {
            return res.status(400).json(FAIL(`Cabecera ${cabecera} inválida: "${crudo}". Valores permitidos: ${valores.join(', ')}.`));
        }
        ctx[cabecera.slice(2)] = valor; // broker, mode, database
    }
    // Se regresan en la respuesta para que el cliente vea con qué contexto se atendió
    res.set('x-broker', ctx.broker ?? 'alpaca');
    res.set('x-mode', ctx.mode ?? 'online');
    return almacen.run(ctx, () => next());
};
