import { OK } from '../../../middlewares/resp.handler.js';
import * as CoberturasService from '../services/coberturas.service.js';

// tipo: PROTECTIVE_PUT o COLLAR (lo fija la ruta)
export const analizar = (tipo) => async (req, res, next) => {
    try { res.status(200).json(OK('Análisis de la cobertura (no se guardó ni se mandó nada).', await CoberturasService.analizar(req.body, tipo))); }
    catch (error) { next(error); }
};

export const crear = (tipo) => async (req, res, next) => {
    try { res.status(201).json(OK('Cobertura guardada en BORRADOR. Mándala con POST /coberturas/{id}/ejecutar.', await CoberturasService.crear(req.body, tipo))); }
    catch (error) { next(error); }
};

export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Coberturas obtenidas.', await CoberturasService.listar(req.query))); }
    catch (error) { next(error); }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Cobertura obtenida.', await CoberturasService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Cobertura eliminada.', await CoberturasService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};

export const ejecutar = async (req, res, next) => {
    try { res.status(200).json(OK('Orden enviada al broker.', await CoberturasService.ejecutar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

export const seguimiento = async (req, res, next) => {
    try { res.status(200).json(OK('Seguimiento de la orden.', await CoberturasService.seguimiento(req.params.id))); }
    catch (error) { next(error); }
};
