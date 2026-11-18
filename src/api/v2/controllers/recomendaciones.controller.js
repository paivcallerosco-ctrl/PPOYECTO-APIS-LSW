// =====================================================================================================
// ARCHIVO: controllers/recomendaciones.controller.js  →  CONTROLADOR DE RECOMENDACIONES
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { OK } from '../../../middlewares/resp.handler.js';
import * as RecomendacionesService from '../services/recomendaciones.service.js';

// GET /recomendaciones                      → modo LIBRE (todas las estrategias)
// GET /recomendaciones?estrategia=wheel     → modo ESTRATEGIA (una estrategia)
// GET /recomendaciones?ticker=NVDA          → modo EMPRESA (qué estrategias le quedan a una empresa)
// Junta los parámetros (estrategia, ticker, refrescar) y regresa el ranking de contratos.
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