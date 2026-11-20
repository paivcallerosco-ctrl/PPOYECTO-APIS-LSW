// =====================================================================================================
// ARCHIVO: controllers/datosEmpresa.controller.js  →  CONTROLADOR DE DATOS DE LA EMPRESA PARA EL SCREENER
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
// Controladores de los datos de empresa del screener: calendario, actividad inusual de opciones, financiero (SEC)
// y volatilidad (IV real + historial + IV Rank). Solo pasan la petición al service y responden con OK.
import { OK } from '../../../middlewares/resp.handler.js';
import * as CalendarioService from '../services/calendario.service.js';
import * as ActividadService from '../services/actividadOpciones.service.js';
import * as OperacionesService from '../services/operaciones.service.js';
import * as FinancieroService from '../services/financiero.service.js';
import * as VolatilidadService from '../services/volatilidad.service.js';

// responder(mensaje, fn): arma un controlador estándar (try → OK(mensaje, resultado) / catch → next(error)) para no repetirlo.
const responder = (mensaje, fn) => async (req, res, next) => {
    try {
        res.status(200).json(OK(mensaje, await fn(req)));
    } catch (error) {
        next(error);
    }
};

// GET /calendario: próximos resultados, ex-dividendo, vencimientos y juntas de la Fed.
// GET /opciones/actividad-inusual: contratos con volumen fuera de lo normal.
// GET /financiero: datos de la SEC (Altman Z, Piotroski, P/E, deuda/EBITDA).
// GET /volatilidad e /iv-rank: IV real y su posición en la historia. POST /volatilidad/registrar: guarda la IV del día.
export const getCalendario = responder('Calendario de la empresa.', (req) => CalendarioService.obtenerCalendario(req.query));
export const getActividadInusual = responder('Actividad de opciones de la empresa.', (req) => ActividadService.obtenerActividad(req.query));
// GET /opciones/operaciones: operaciones individuales del día (odd lots, bloques, sweeps).
export const getOperaciones = responder('Operaciones individuales del día.', (req) => OperacionesService.obtenerOperaciones(req.query));
export const getFinanciero = responder('Datos financieros de la empresa.', (req) => FinancieroService.obtenerFinanciero(req.query));
export const getVolatilidad = responder('Volatilidad implícita de la empresa.', (req) => VolatilidadService.obtenerVolatilidad(req.query));
export const getIvRank = responder('IV Rank de la empresa.', (req) => VolatilidadService.obtenerIvRank(req.query));
export const postRegistrarIv = responder('IV del día registrada.', (req) => VolatilidadService.registrarVarios(req.body));
