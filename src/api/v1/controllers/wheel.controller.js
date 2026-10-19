import { OK } from '../../../middlewares/resp.handler.js';
import * as WheelService from '../services/wheel.service.js';

export const analizar = (req, res, next) => {
    try {
        res.status(200).json(OK('Análisis de The Wheel calculado.', WheelService.analizar(req.body)));
    } catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try {
        res.status(201).json(OK('Posición de The Wheel creada.', await WheelService.crear(req.body)));
    } catch (error) { next(error); }
};

export const listar = async (req, res, next) => {
    try {
        res.status(200).json(OK('Posiciones de The Wheel obtenidas.', await WheelService.listar(req.query)));
    } catch (error) { next(error); }
};

export const avanzar = async (req, res, next) => {
    try {
        res.status(200).json(OK('Ciclo del Wheel avanzado.', await WheelService.avanzar(req.params.id)));
    } catch (error) { next(error); }
};