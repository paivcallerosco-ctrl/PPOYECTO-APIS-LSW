// Controladores de los datos de empresa del screener: calendario, actividad inusual de opciones, financiero (SEC)
// y volatilidad (IV real + historial + IV Rank). Solo pasan la petición al service y responden con OK.
import { OK } from '../../../middlewares/resp.handler.js';
import * as CalendarioService from '../services/calendario.service.js';
import * as ActividadService from '../services/actividadOpciones.service.js';
import * as FinancieroService from '../services/financiero.service.js';
import * as VolatilidadService from '../services/volatilidad.service.js';

const responder = (mensaje, fn) => async (req, res, next) => {
    try {
        res.status(200).json(OK(mensaje, await fn(req)));
    } catch (error) {
        next(error);
    }
};

export const getCalendario = responder('Calendario de la empresa.', (req) => CalendarioService.obtenerCalendario(req.query));
export const getActividadInusual = responder('Actividad de opciones de la empresa.', (req) => ActividadService.obtenerActividad(req.query));
export const getFinanciero = responder('Datos financieros de la empresa.', (req) => FinancieroService.obtenerFinanciero(req.query));
export const getVolatilidad = responder('Volatilidad implícita de la empresa.', (req) => VolatilidadService.obtenerVolatilidad(req.query));
export const getIvRank = responder('IV Rank de la empresa.', (req) => VolatilidadService.obtenerIvRank(req.query));
export const postRegistrarIv = responder('IV del día registrada.', (req) => VolatilidadService.registrarVarios(req.body));
