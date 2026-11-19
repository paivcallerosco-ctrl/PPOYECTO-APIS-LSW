// =====================================================================================================
// ARCHIVO: controllers/mercado.controller.js  →  CONTROLADOR DE DATOS DE MERCADO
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
import * as MercadoService from '../services/mercado.service.js';

// GET /mercado/barras: velas diarias (o intradía con ?timeframe=5Min…) de una acción para la gráfica de la PWA.
export const getBarras = async (req, res, next) => {
    try {
        res.status(200).json(OK('Velas de la empresa (diarias o intradía según timeframe).', await MercadoService.obtenerBarras(req.query)));
    } catch (error) {
        next(error);
    }
};

// GET /mercado/mapa: cómo van ~110 empresas grandes (y las de la base), por sector, para el mapa de calor de la PWA
// GET /mercado/mapa: cómo van ~110 empresas grandes por sector (mapa de calor).
export const getMapa = async (req, res, next) => {
    try {
        const { obtenerMapa } = await import('../services/mapaMercado.service.js');
        res.status(200).json(OK('Mapa del mercado.', await obtenerMapa(req.query)));
    } catch (error) {
        next(error);
    }
};

// GET /mercado/diagnostico?ticker=TSLA&broker=webull: revisa paso por paso si el broker da lo que piden las recomendaciones
// GET /mercado/diagnostico: revisa paso por paso si el broker da lo que necesitan las recomendaciones.
export const getDiagnostico = async (req, res, next) => {
    try {
        const { diagnosticar } = await import('../services/diagnostico.service.js');
        res.status(200).json(OK('Diagnóstico de datos del broker.', await diagnosticar(req.query)));
    } catch (error) {
        next(error);
    }
};
