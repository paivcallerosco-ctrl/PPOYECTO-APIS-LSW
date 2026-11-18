// =====================================================================================================
// ARCHIVO: controllers/gammaScalping.controller.js  →  CONTROLADOR DE GAMMA SCALPING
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
import * as GammaService from '../services/gammaScalping.service.js';

// POST /analizar: griegas, punto de equilibrio diario, Monte Carlo y backtest, sin guardar.
export const analizar = (req, res, next) => {
    try {
        const resultado = GammaService.analizar(req.body);
        res.status(200).json(OK('Análisis de Gamma Scalping calculado.', resultado));
    } catch (error) { next(error); }
};

// POST: guarda la posición en BORRADOR.
export const crear = async (req, res, next) => {
    try {
        const resultado = await GammaService.crear(req.body);
        res.status(201).json(OK('Posición de Gamma Scalping guardada.', resultado));
    } catch (error) { next(error); }
};

// POST /:id/ejecutar: manda la orden de opciones al broker.
export const ejecutar = async (req, res, next) => {
    try {
        const resultado = await GammaService.ejecutar(req.params.id, req.body);
        res.status(200).json(OK(`Orden de Gamma Scalping enviada a ${resultado.broker}.`, resultado));
    } catch (error) { next(error); }
};

// GET /:id/orden: revisa en el broker si la orden ya se llenó.
export const ordenEstado = async (req, res, next) => {
    try {
        const resultado = await GammaService.ordenEstado(req.params.id, req.query);
        res.status(200).json(OK(resultado.llenada ? 'Orden llena: la posición quedó ABIERTA.' : `Estado de la orden: ${resultado.estado}.`, resultado));
    } catch (error) { next(error); }
};

// POST /:id/cerrar: vende las opciones y las acciones de cobertura y calcula el P/L final.
export const cerrar = async (req, res, next) => {
    try {
        const resultado = await GammaService.cerrar(req.params.id, req.body);
        res.status(200).json(OK('Posición de Gamma Scalping cerrada.', resultado));
    } catch (error) { next(error); }
};

// POST /:id/ajustar: rebalancea (compra/vende acciones para volver a delta 0).
export const ajustar = async (req, res, next) => {
    try {
        const resultado = await GammaService.ajustar(req.params.id, req.body);
        res.status(200).json(OK(resultado.rebalanceado
            ? (resultado.orden_acciones ? `Posición ajustada: orden de acciones enviada a ${resultado.orden_acciones.broker}.` : 'Posición ajustada (Gamma Scalped).')
            : resultado.mensaje, resultado));
    } catch (error) { next(error); }
};

// GET /:id/seguimiento: P/L y delta de hoy.
export const seguimiento = async (req, res, next) => {
    try {
        const resultado = await GammaService.seguimiento(req.params.id, req.query);
        res.status(200).json(OK('Seguimiento de la posición de Gamma Scalping.', resultado));
    } catch (error) { next(error); }
};

// GET: todas las posiciones.
export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones de Gamma Scalping.', await GammaService.listar(req.query))); }
    catch (error) { next(error); }
};

// GET /:id: una posición.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición de Gamma Scalping.', await GammaService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

// DELETE /:id: la borra.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Posición de Gamma Scalping eliminada.', await GammaService.eliminar(req.params.id, req.query))); }
    catch (error) { next(error); }
};