import * as IvServices from '../services/iv.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//POST - volatilidad implícita (Newton-Raphson) vs Binomial
export const calcularIV = async (req, res, next) => {
  try {
    const resultado = await IvServices.calcularIV(req.body);
    res.status(200).json(OK('Volatilidad implícita calculada.', resultado));
  } catch (error) {
    next(error);
  }
};
