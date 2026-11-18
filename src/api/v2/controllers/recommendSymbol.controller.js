import { OK } from '../../../middlewares/resp.handler.js';
import * as RecommendService from '../services/recommendSymbol.service.js';

export const recomendar = async (req, res, next) => {
    try {
        const resultado = await RecommendService.recomendar(req.body);
        res.status(200).json(OK('Símbolo OCC recomendado.', resultado));
    } catch (error) {
        next(error);
    }
};
