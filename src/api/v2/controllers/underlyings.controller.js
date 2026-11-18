// =====================================================================================================
// ARCHIVO: controllers/underlyings.controller.js  →  CONTROLADOR DE CRUD DE EMPRESAS (underlyings en Mongo)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';
import * as UnderlyingsService from '../services/underlyings.service.js';

// notFound: si el service no encontró nada, lanza 404 (boom.notFound) en lugar de responder vacío.
const notFound = (item) => {
    if (!item) throw boom.notFound('No se encontró el underlying requerido.');
    return item;
};

// GET /underlyings: todas (las usa la lista del screener).
export const listar = async (req, res, next) => {
    try {
        const items = await UnderlyingsService.listar(req.query);
        res.status(200).json(OK('Underlyings obtenidos.', items));
    } catch (error) { next(error); }
};

// GET /underlyings/:ticker: una.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying obtenido.', notFound(await UnderlyingsService.obtener(req.params.id)))); }
    catch (error) { next(error); }
};

// POST: agrega una empresa.
export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Underlying creado.', await UnderlyingsService.crear(req.body))); }
    catch (error) { next(error); }
};

// POST /varios: agrega varias de un jalón.
export const crearVarios = async (req, res, next) => {
    try { res.status(201).json(OK('Underlyings creados.', await UnderlyingsService.crearVarios(req.body))); }
    catch (error) { next(error); }
};

// PUT: la cambia (ej. activo: false para ocultarla).
export const actualizar = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying actualizado.', notFound(await UnderlyingsService.actualizar(req.params.id, req.body)))); }
    catch (error) { next(error); }
};

// DELETE: la borra.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying eliminado.', notFound(await UnderlyingsService.eliminar(req.params.id)))); }
    catch (error) { next(error); }
};
