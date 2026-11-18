import { OK } from '../../../middlewares/resp.handler.js';
import * as PMCCService from '../services/pmcc.service.js';
import { optimizar as optimizarPMCC } from '../services/pmccOptimizar.service.js';

export const analizar = (req, res, next) => {
    try { res.status(200).json(OK('Análisis PMCC', PMCCService.analizar(req.body))); }
    catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('PMCC creada', await PMCCService.crear(req.body))); }
    catch (error) { next(error); }
};

export const ejecutar = async (req, res, next) => {
    try { res.status(200).json(OK('Orden enviada', await PMCCService.ejecutar(req.params.id))); }
    catch (error) { next(error); }
};

export const seguimiento = async (req, res, next) => {
    try { res.status(200).json(OK('Seguimiento', await PMCCService.seguimiento(req.params.id))); }
    catch (error) { next(error); }
};

export const rolar = async (req, res, next) => {
    try { res.status(200).json(OK('PMCC rolada', await PMCCService.rolar(req.params.id, req.body))); }
    catch (error) { next(error); }
};

export const optimizar = async (req, res, next) => {
    try { res.status(200).json(OK('Mejores PMCC encontradas', await optimizarPMCC(req.body))); }
    catch (error) { next(error); }
};

export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones PMCC', await PMCCService.listar(req.query))); }
    catch (error) { next(error); }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición PMCC', await PMCCService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('PMCC eliminada', await PMCCService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};