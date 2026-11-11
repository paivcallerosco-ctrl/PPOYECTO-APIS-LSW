import { OK } from '../../../middlewares/resp.handler.js';
import * as NoticiasService from '../services/noticias.service.js';

export const getNoticias = async (req, res, next) => {
    try {
        res.status(200).json(OK('Noticias de la empresa.', await NoticiasService.obtenerNoticias(req.query)));
    } catch (error) {
        next(error);
    }
};