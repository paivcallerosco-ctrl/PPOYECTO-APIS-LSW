// =====================================================================================================
// ARCHIVO: controllers/pmcc.controller.js  →  CONTROLADOR DE PMCC (POOR MAN'S COVERED CALL)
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
import * as PMCCService from '../services/pmcc.service.js';
import { optimizar as optimizarPMCC } from '../services/pmccOptimizar.service.js';

// POST /analizar: calcula débito, ganancia y pérdida máximas y breakevens sin guardar.
export const analizar = (req, res, next) => {
    try { res.status(200).json(OK('Análisis PMCC', PMCCService.analizar(req.body))); }
    catch (error) { next(error); }
};

// POST: guarda la PMCC en BORRADOR.
export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('PMCC creada', await PMCCService.crear(req.body))); }
    catch (error) { next(error); }
};

// POST /:id/ejecutar: manda la orden de 2 piernas al broker.
export const ejecutar = async (req, res, next) => {
    try { res.status(200).json(OK('Orden enviada', await PMCCService.ejecutar(req.params.id))); }
    catch (error) { next(error); }
};

// GET /:id/seguimiento: P/L de hoy y estado de la orden.
export const seguimiento = async (req, res, next) => {
    try { res.status(200).json(OK('Seguimiento', await PMCCService.seguimiento(req.params.id))); }
    catch (error) { next(error); }
};

// POST /:id/rolar: recompra la call corta y vende una nueva.
export const rolar = async (req, res, next) => {
    try { res.status(200).json(OK('PMCC rolada', await PMCCService.rolar(req.params.id, req.body))); }
    catch (error) { next(error); }
};

// POST /optimizar: prueba combinaciones de strikes y vencimientos y regresa las mejores.
export const optimizar = async (req, res, next) => {
    try { res.status(200).json(OK('Mejores PMCC encontradas', await optimizarPMCC(req.body))); }
    catch (error) { next(error); }
};

// GET: todas las PMCC.
export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones PMCC', await PMCCService.listar(req.query))); }
    catch (error) { next(error); }
};

// GET /:id: una PMCC.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición PMCC', await PMCCService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

// DELETE /:id: la borra.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('PMCC eliminada', await PMCCService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};