// =====================================================================================================
// ARCHIVO: controllers/ratioSpread.controller.js  →  CONTROLADOR DE RATIO SPREAD (ANÁLISIS)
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
import * as RatioSpreadServices from '../services/ratioSpread.service.js';
import * as SugerirService from '../services/sugerirStrikes.service.js';

// POST /estrategias/ratio-spread/analizar
// POST /estrategias/ratio-spread/analizar: analiza un ratio o backspread sin guardar.
export const analizar = async (req, res, next) => {
    try {
        const analisis = RatioSpreadServices.analizar(req.body);
        res.status(200).json(OK('Análisis calculado.', analisis));
    } catch (error) {
        next(error);
    }
};

// POST /estrategias/ratio-spread/sugerir
// POST /estrategias/ratio-spread/sugerir: propone K1 y K2 con la cadena real.
export const sugerir = async (req, res, next) => {
    try {
        const resultado = await SugerirService.sugerir(req.body);
        res.status(200).json(OK('Candidatos sugeridos.', resultado));
    } catch (error) {
        next(error);
    }
};
