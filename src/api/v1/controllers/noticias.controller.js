
import { OK } from '../../../middlewares/resp.handler.js';
import * as NoticiasService from '../services/noticias.service.js';

// GET /noticias?ticker=AAPL&horas=72
// Permite seleccionar el broker mediante x-broker o ?broker=
export const getNoticias = async (req, res, next) => {
    try {
        const broker = String(
            req.headers['x-broker'] ||
            req.query.broker ||
            'alpaca'
        ).trim().toLowerCase();

        const resultado = await NoticiasService.obtenerNoticias({
            ...req.query,
            broker,
        });

        res.status(200).json(
            OK('Noticias de la empresa.', resultado)
        );
    } catch (error) {
        next(error);
    }
};
