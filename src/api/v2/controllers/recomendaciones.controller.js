import { OK } from '../../../middlewares/resp.handler.js';
import * as RecomendacionesService from '../services/recomendaciones.service.js';

// GET /recomendaciones                      → modo LIBRE (todas las estrategias)
// GET /recomendaciones?estrategia=wheel     → modo ESTRATEGIA (una estrategia)
// GET /recomendaciones?ticker=NVDA          → modo EMPRESA (qué estrategias le quedan a una empresa)
export const getRecomendaciones = async (req, res, next) => {
    try {
        const refrescar = ['1', 'true', 'si'].includes(String(req.query.refrescar ?? '').trim().toLowerCase());
        const resultado = await RecomendacionesService.obtenerRecomendaciones({
            refrescar,
            estrategia: req.query.estrategia,
            ticker: req.query.ticker,
        });
        const mensajes = {
            LIBRE: 'Recomendaciones por estrategia.',
            ESTRATEGIA: `Recomendaciones de ${resultado.estrategia}.`,
            EMPRESA: `Estrategias para ${resultado.ticker}.`,
        };
        res.status(200).json(OK(mensajes[resultado.modo], resultado));
    } catch (error) {
        next(error);
    }
};