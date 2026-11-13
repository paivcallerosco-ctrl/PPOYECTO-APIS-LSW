import { OK } from '../../../middlewares/resp.handler.js';
import * as RatioSpreadServices from '../services/ratioSpread.service.js';
import * as SugerirService from '../services/sugerirStrikes.service.js';

// POST /estrategias/ratio-spread/analizar
export const analizar = async (req, res, next) => {
    try {
        const analisis = RatioSpreadServices.analizar(req.body);
        res.status(200).json(OK('Análisis calculado.', analisis));
    } catch (error) {
        next(error);
    }
};

// POST /estrategias/ratio-spread/sugerir
export const sugerir = async (req, res, next) => {
    try {
        const resultado = await SugerirService.sugerir(req.body);
        res.status(200).json(OK('Candidatos sugeridos.', resultado));
    } catch (error) {
        next(error);
    }
};
