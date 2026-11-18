import * as ValuarServices from '../services/valuar.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//POST - valúa una opción y guarda el resultado en Mongo
export const valuar = async (req, res, next) => {
  try {
    const valuacion = await ValuarServices.valuar(req.body);
    res.status(201).json(OK('Valuación calculada y guardada.', valuacion));
  } catch (error) {
    next(error);
  }
};
