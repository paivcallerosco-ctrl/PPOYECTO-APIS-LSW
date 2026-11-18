import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js';
import * as UnderlyingsService from '../services/underlyings.service.js';

const notFound = (item) => {
    if (!item) throw boom.notFound('No se encontró el underlying requerido.');
    return item;
};

export const listar = async (req, res, next) => {
    try {
        const items = await UnderlyingsService.listar(req.query);
        res.status(200).json(OK('Underlyings obtenidos.', items));
    } catch (error) { next(error); }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying obtenido.', notFound(await UnderlyingsService.obtener(req.params.id)))); }
    catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Underlying creado.', await UnderlyingsService.crear(req.body))); }
    catch (error) { next(error); }
};

export const crearVarios = async (req, res, next) => {
    try { res.status(201).json(OK('Underlyings creados.', await UnderlyingsService.crearVarios(req.body))); }
    catch (error) { next(error); }
};

export const actualizar = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying actualizado.', notFound(await UnderlyingsService.actualizar(req.params.id, req.body)))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Underlying eliminado.', notFound(await UnderlyingsService.eliminar(req.params.id)))); }
    catch (error) { next(error); }
};
