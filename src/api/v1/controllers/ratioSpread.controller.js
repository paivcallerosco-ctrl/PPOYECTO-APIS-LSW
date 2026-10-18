import * as RatioSpreadServices from '../services/ratioSpread.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//POST - analiza un Ratio Spread / Backspread sin guardar
export const analizar = async (req, res, next) => {
  try {
    const analisis = RatioSpreadServices.analizar(req.body);
    res.status(200).json(OK('Análisis calculado.', analisis));
  } catch (error) {
    next(error);
  }
};