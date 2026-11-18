import { OK } from '../../../middlewares/resp.handler.js';
import * as IndicadoresService from '../services/indicadores.service.js';

export const getIndicadores = async (req, res, next) => {
    try {
        res.status(200).json(OK('Indicadores técnicos de la empresa.', await IndicadoresService.obtenerIndicadores(req.query)));
    } catch (error) {
        next(error);
    }
};