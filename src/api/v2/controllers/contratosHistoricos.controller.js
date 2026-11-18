import { OK } from '../../../middlewares/resp.handler.js';
import * as ContratosHistoricosService from '../services/contratosHistoricos.service.js';

export const getContratosHistoricos = async (req, res, next) => {
    try {
        res.status(200).json(OK('Contrato exacto de cada señal.', await ContratosHistoricosService.obtenerContratosHistoricos(req.query)));
    } catch (error) {
        next(error);
    }
};
