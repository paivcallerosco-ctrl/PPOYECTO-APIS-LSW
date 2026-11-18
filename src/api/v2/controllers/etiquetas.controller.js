// =====================================================================================================
// ARCHIVO: controllers/etiquetas.controller.js  →  CONTROLADOR DE CRUD DE ETIQUETAS (CATÁLOGO DE CONFIGURACIÓN EN MONGO)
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
import * as EtiquetasService from '../services/etiquetas.service.js';

// notFound: si el service no encontró nada, lanza 404 (boom.notFound) en lugar de responder vacío.
const notFound = (item) => {
    if (!item) throw boom.notFound('No se encontró la etiqueta requerida.');
    return item;
};

// GET /etiquetas: todas.
export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiquetas obtenidas.', await EtiquetasService.listar())); }
    catch (error) { next(error); }
};

// GET /etiquetas/clave/:clave: una por su clave (ej. sp500_universo).
export const obtenerPorClave = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta obtenida.', notFound(await EtiquetasService.obtenerPorClave(req.params.clave)))); }
    catch (error) { next(error); }
};

// GET /etiquetas/:id: una por id.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta obtenida.', notFound(await EtiquetasService.obtener(req.params.id)))); }
    catch (error) { next(error); }
};

// POST /etiquetas: crea una (el service rechaza claves que parezcan secretos).
export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Etiqueta creada.', await EtiquetasService.crear(req.body))); }
    catch (error) { next(error); }
};

// PUT /etiquetas/:id: la cambia.
export const actualizar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta actualizada.', notFound(await EtiquetasService.actualizar(req.params.id, req.body)))); }
    catch (error) { next(error); }
};

// DELETE /etiquetas/:id: la borra.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta eliminada.', notFound(await EtiquetasService.eliminar(req.params.id)))); }
    catch (error) { next(error); }
};
