// =====================================================================================================
// ARCHIVO: controllers/coberturas.controller.js  →  CONTROLADOR DE COBERTURAS (PROTECTIVE PUT Y COLLAR)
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
import * as CoberturasService from '../services/coberturas.service.js';

// tipo: PROTECTIVE_PUT o COLLAR (lo fija la ruta)
// POST .../analizar: calcula costo, piso, techo y breakeven sin guardar. (tipo) = función que regresa el controlador
// ya "amarrado" a PROTECTIVE_PUT o COLLAR, para usar el mismo código en las dos rutas.
export const analizar = (tipo) => async (req, res, next) => {
    try { res.status(200).json(OK('Análisis de la cobertura (no se guardó ni se mandó nada).', await CoberturasService.analizar(req.body, tipo))); }
    catch (error) { next(error); }
};

// POST: guarda la cobertura en BORRADOR con su análisis (201).
export const crear = (tipo) => async (req, res, next) => {
    try { res.status(201).json(OK('Cobertura guardada en BORRADOR. Mándala con POST /coberturas/{id}/ejecutar.', await CoberturasService.crear(req.body, tipo))); }
    catch (error) { next(error); }
};

// GET: lista las coberturas (se puede filtrar por query).
export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Coberturas obtenidas.', await CoberturasService.listar(req.query))); }
    catch (error) { next(error); }
};

// GET /:id: una cobertura.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Cobertura obtenida.', await CoberturasService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

// DELETE /:id: borra la cobertura.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Cobertura eliminada.', await CoberturasService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};

// POST /:id/ejecutar: manda la orden al broker.
export const ejecutar = async (req, res, next) => {
    try { res.status(200).json(OK('Orden enviada al broker.', await CoberturasService.ejecutar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

// GET /:id/seguimiento: cómo va la cobertura con el precio de hoy.
export const seguimiento = async (req, res, next) => {
    try { res.status(200).json(OK('Seguimiento de la orden.', await CoberturasService.seguimiento(req.params.id))); }
    catch (error) { next(error); }
};
