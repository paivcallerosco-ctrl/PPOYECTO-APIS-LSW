// Adaptador de Webull (Fase 7) con la MISMA interfaz que alpaca.adapter.js, para que x-broker: webull funcione en
// cualquier ruta sin cambiar los servicios.
//
// Estado: Webull pide registrar una app en su portal de OpenAPI (WEBULL_APP_KEY / WEBULL_APP_SECRET) y firmar cada
// petición; el equipo todavía no tiene acceso al sandbox, así que nada de esto se ha podido probar contra Webull.
//   - Sin llaves  → 503 "Webull no está configurado" (igual que Alpaca sin llaves).
//   - Con llaves → 501 "todavía no implementado": cada función se implementa cuando haya sandbox para probarla.
// Cuando se implemente, cada función debe regresar los datos con la forma de Alpaca (por ejemplo, obtenerCadena →
// { snapshots: { OCC: { latestQuote: { bp, ap }, greeks, impliedVolatility } } }).
import boom from '@hapi/boom';
import config from '../../../../config/config.js';

const pendiente = (funcion) => async () => {
    if (!config.WEBULL_APP_KEY || !config.WEBULL_APP_SECRET) {
        throw boom.serverUnavailable('Webull no está configurado: faltan WEBULL_APP_KEY o WEBULL_APP_SECRET. Usa x-broker: alpaca.');
    }
    throw boom.notImplemented(`Webull: ${funcion} todavía no está implementado (falta acceso al sandbox para probarlo). Usa x-broker: alpaca.`);
};

export const obtenerCuenta = pendiente('obtenerCuenta');
export const obtenerPosiciones = pendiente('obtenerPosiciones');
export const listarOrdenes = pendiente('listarOrdenes');
export const consultarOrden = pendiente('consultarOrden');
export const enviarOrden = pendiente('enviarOrden');
export const consultarOrdenPorClienteId = pendiente('consultarOrdenPorClienteId');
export const obtenerActividades = pendiente('obtenerActividades');
export const cancelarOrden = pendiente('cancelarOrden');
export const obtenerCadena = pendiente('obtenerCadena');
export const obtenerSpot = pendiente('obtenerSpot');
export const obtenerBars = pendiente('obtenerBars');
export const obtenerNoticias = pendiente('obtenerNoticias');
