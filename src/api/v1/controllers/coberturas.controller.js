import { OK } from '../../../middlewares/resp.handler.js';
import * as CoberturasService from '../services/coberturas.service.js';

export const postProtectivePut = async (req, res, next) => {
    try {
        const resultado = await CoberturasService.ejecutarCobertura(req.body, 'PROTECTIVE_PUT');
        res.status(201).json(OK('Cobertura ejecutada.', resultado));
    } catch (error) { next(error); }
};

export const postCollarSpread = async (req, res, next) => {
    try {
        const resultado = await CoberturasService.ejecutarCobertura(req.body, 'COLLAR');
        res.status(201).json(OK('Collar Spread ejecutado.', resultado));
    } catch (error) { next(error); }
};
