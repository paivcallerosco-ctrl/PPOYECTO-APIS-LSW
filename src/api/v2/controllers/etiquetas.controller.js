import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';
import * as EtiquetasService from '../services/etiquetas.service.js';

const notFound = (item) => {
    if (!item) throw boom.notFound('No se encontró la etiqueta requerida.');
    return item;
};

export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiquetas obtenidas.', await EtiquetasService.listar())); }
    catch (error) { next(error); }
};

export const obtenerPorClave = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta obtenida.', notFound(await EtiquetasService.obtenerPorClave(req.params.clave)))); }
    catch (error) { next(error); }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta obtenida.', notFound(await EtiquetasService.obtener(req.params.id)))); }
    catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Etiqueta creada.', await EtiquetasService.crear(req.body))); }
    catch (error) { next(error); }
};

export const actualizar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta actualizada.', notFound(await EtiquetasService.actualizar(req.params.id, req.body)))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Etiqueta eliminada.', notFound(await EtiquetasService.eliminar(req.params.id)))); }
    catch (error) { next(error); }
};
