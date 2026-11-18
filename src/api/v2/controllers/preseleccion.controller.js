import { OK } from '../../../middlewares/resp.handler.js';
import * as PreseleccionService from '../services/preseleccion.service.js';

export const getPreseleccion = async (req, res, next) => {
    try {
        const resultado = await PreseleccionService.preseleccion(req.query);
        res.status(200).json(OK('Preselección calculada.', resultado));
    } catch (error) {
        next(error);
    }
};
