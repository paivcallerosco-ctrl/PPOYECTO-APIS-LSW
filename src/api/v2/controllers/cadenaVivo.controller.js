import { OK } from '../../../middlewares/resp.handler.js';
import { obtenerCadenaVivo } from '../services/cadenaVivo.service.js';

// GET /cadenas-opciones/:ticker/vivo?broker=&vencimiento=&tipo=
export const getCadenaVivo = async (req, res, next) => {
    try {
        res.status(200).json(OK('Cadena obtenida del broker.', await obtenerCadenaVivo(req.params.ticker, req.query)));
    } catch (error) {
        next(error);
    }
};