// Protección de rutas (Fase 7). Regla del equipo: piden token las rutas que MANDAN ÓRDENES o CAMBIAN DATOS
// (POST, PUT, PATCH, DELETE). Quedan libres:
//   - todas las de solo lectura (GET), Swagger y /health
//   - las de cálculo que no guardan una posición: */analizar, /optimizar, /sugerir, /quant/valuar, /quant/iv,
//     /metrics, /payoff-matrix, /recommend-option-symbol
//   - POST /auth (es la que da el token)
// Sin JWT_SECRET en el .env las rutas protegidas responden 503: nunca quedan abiertas por un olvido.
import { FAIL } from './resp.handler.js';
import { verificar } from '../api/v2/services/auth.service.js';

const METODOS_QUE_CAMBIAN = ['POST', 'PUT', 'PATCH', 'DELETE'];

// Rutas de cálculo (POST) que no guardan posiciones ni mandan órdenes. Se comparan contra la ruta SIN el prefijo (/api/v2 o /api/v1).
const LIBRES = [
    /^\/auth\/?$/,
    /\/analizar\/?$/,
    /^\/estrategias\/pmcc\/optimizar\/?$/,
    /^\/estrategias\/ratio-spread\/sugerir\/?$/,
    /^\/quant\/(valuar|iv)\/?$/,
    /^\/metrics\/?$/,
    /^\/payoff-matrix\/?$/,
    /^\/recommend-option-symbol\/?$/,
];

export const esLibre = (metodo, ruta) =>
    !METODOS_QUE_CAMBIAN.includes(String(metodo).toUpperCase()) || LIBRES.some((r) => r.test(ruta));

const responderError = (res, error) => {
    const status = error.isBoom ? error.output.statusCode : 500;
    if (status === 401) res.set('WWW-Authenticate', 'Bearer');
    return res.status(status).json(FAIL(error.isBoom ? error.output.payload.message : 'Error interno del servidor.'));
};

// Exige un token válido: deja el usuario en req.usuario
export const requiereToken = (req, res, next) => {
    const cabecera = String(req.headers.authorization ?? '');
    const [tipo, token] = cabecera.split(' ');
    try {
        if (tipo !== 'Bearer' || !token) {
            // Primero revisa que el servidor tenga JWT_SECRET (503) antes de pedir el token (401)
            verificar('x');
        }
        req.usuario = verificar(token);
        return next();
    } catch (error) {
        if (error.isBoom && error.output.statusCode === 401 && (tipo !== 'Bearer' || !token)) {
            res.set('WWW-Authenticate', 'Bearer');
            return res.status(401).json(FAIL('Esta ruta manda órdenes o cambia datos: inicia sesión con POST /auth y manda Authorization: Bearer <token>.'));
        }
        return responderError(res, error);
    }
};

// Se monta una vez antes de todas las rutas: decide por método y ruta
export const protegerEscrituras = (req, res, next) => (esLibre(req.method, req.path) ? next() : requiereToken(req, res, next));
