import { OK } from '../../../middlewares/resp.handler.js';
import * as GammaService from '../services/gammaScalping.service.js';

export const analizar = (req, res, next) => {
    try {
        const resultado = GammaService.analizar(req.body);
        res.status(200).json(OK('Análisis de Gamma Scalping calculado.', resultado));
    } catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try {
        const resultado = await GammaService.crear(req.body);
        res.status(201).json(OK('Posición de Gamma Scalping guardada.', resultado));
    } catch (error) { next(error); }
};

export const ajustar = async (req, res, next) => {
    try {
        const resultado = await GammaService.ajustar(req.params.id, req.body);
        res.status(200).json(OK('Posición ajustada (Gamma Scalped).', resultado));
    } catch (error) { next(error); }
};
