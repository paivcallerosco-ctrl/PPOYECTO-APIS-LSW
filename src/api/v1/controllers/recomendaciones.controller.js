import { OK } from '../../../middlewares/resp.handler.js';
import * as RecomendacionesService from '../services/recomendaciones.service.js';

export const getRecomendaciones = async (req, res, next) => {
    try {
        const refrescar = ['1', 'true', 'si'].includes(String(req.query.refrescar ?? '').trim().toLowerCase());
        const resultado = await RecomendacionesService.obtenerRecomendaciones({ refrescar });
        res.status(200).json(OK('Recomendaciones por estrategia.', resultado));
    } catch (error) {
        next(error);
    }
};
