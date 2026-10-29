import { OK } from '../../../middlewares/resp.handler.js';
import * as RecomendacionesService from '../services/recomendaciones.service.js';

export const getRecomendaciones = (req, res, next) => {
    try {
        const data = RecomendacionesService.obtenerRecomendaciones();
        res.status(200).json(OK('Recomendaciones obtenidas.', data));
    } catch (error) {
        next(error);
    }
};