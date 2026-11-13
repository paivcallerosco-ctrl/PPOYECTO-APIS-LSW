import { OK } from '../../../middlewares/resp.handler.js';
import * as MercadoService from '../services/mercado.service.js';

export const getBarras = async (req, res, next) => {
    try {
        res.status(200).json(OK('Velas diarias de la empresa.', await MercadoService.obtenerBarras(req.query)));
    } catch (error) {
        next(error);
    }
};
