import { OK } from '../../../middlewares/resp.handler.js';
import * as EmpresasService from '../services/empresas.service.js';

export const getNombre = async (req, res, next) => {
    try {
        res.status(200).json(OK('Nombre de la empresa.', await EmpresasService.obtenerNombre(req.params.ticker)));
    } catch (error) {
        next(error);
    }
};
