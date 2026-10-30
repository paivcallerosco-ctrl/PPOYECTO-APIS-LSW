import { OK } from '../../../middlewares/resp.handler.js';
import * as WheelService from '../services/wheel.service.js';

export const analizar = (req, res, next) => {
    try { res.status(200).json(OK('Análisis de The Wheel calculado.', WheelService.analizar(req.body))); }
    catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Posición creada.', await WheelService.crear(req.body))); }
    catch (error) { next(error); }
};

export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones obtenidas.', await WheelService.listar(req.query))); }
    catch (error) { next(error); }
};

export const avanzar = async (req, res, next) => {
    try { res.status(200).json(OK('Ciclo avanzado.', await WheelService.avanzar(req.params.id, req.body))); }
    catch (error) { next(error); }
};

export const resumen = async (req, res, next) => {
    try { res.status(200).json(OK('Resumen del ciclo.', await WheelService.resumenCiclo(req.params.ciclo_id))); }
    catch (error) { next(error); }
};
