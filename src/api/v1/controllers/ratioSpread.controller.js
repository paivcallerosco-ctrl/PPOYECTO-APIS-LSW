import { OK } from '../../../middlewares/resp.handler.js';
import * as RatioSpreadServices from '../services/ratioSpread.service.js';
import { obtenerCadenaVivo } from '../services/cadenaVivo.service.js';
import * as SugerirService from '../services/sugerirStrikes.service.js';

// POST /estrategias/ratio-spread/analizar
export const analizar = async (req, res, next) => {
    try {
        const analisis = RatioSpreadServices.analizar(req.body);
        res.status(200).json(OK('Análisis calculado.', analisis));
    } catch (error) {
        next(error);
    }
};

// GET /estrategias/ratio-spread/cadena/:ticker?broker=&vencimiento=&tipo=
// OBSOLETA: alias de GET /cadenas-opciones/:ticker/vivo. La lógica se movió a services/cadenaVivo.service.js;
// esta ruta responde igual que antes y avisa con las cabeceras Deprecation y Link cuál usar.
export const getCadena = async (req, res, next) => {
    try {
        const datos = await obtenerCadenaVivo(req.params.ticker, req.query);
        res.set('Deprecation', 'true');
        res.set('Link', `<${req.baseUrl.replace(/\/estrategias\/ratio-spread$/, '')}/cadenas-opciones/${datos.ticker}/vivo>; rel="successor-version"`);
        res.status(200).json(OK('Cadena obtenida del broker.', datos));
    } catch (error) {
        next(error);
    }
};

// POST /estrategias/ratio-spread/sugerir
export const sugerir = async (req, res, next) => {
    try {
        const resultado = await SugerirService.sugerir(req.body);
        res.status(200).json(OK('Candidatos sugeridos.', resultado));
    } catch (error) {
        next(error);
    }
};