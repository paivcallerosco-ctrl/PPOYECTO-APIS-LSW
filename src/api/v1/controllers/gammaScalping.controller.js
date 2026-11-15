import { OK } from '../../../middlewares/resp.handler.js';
import * as GammaService from '../services/gammaScalping.service.js';

export const analizar = (req, res, next) => {
    try {
        const resultado = GammaService.analizar(req.body);
        res.status(200).json(OK('Análisis de Gamma Scalping calculado.', resultado));
    } catch (error) { next(error); }
};

export const crear = async (req, res, next) => {
    try {
        const resultado = await GammaService.crear(req.body);
        res.status(201).json(OK('Posición de Gamma Scalping guardada.', resultado));
    } catch (error) { next(error); }
};

export const ejecutar = async (req, res, next) => {
    try {
        const resultado = await GammaService.ejecutar(req.params.id, req.body);
        res.status(200).json(OK(`Orden de Gamma Scalping enviada a ${resultado.broker}.`, resultado));
    } catch (error) { next(error); }
};

export const ordenEstado = async (req, res, next) => {
    try {
        const resultado = await GammaService.ordenEstado(req.params.id, req.query);
        res.status(200).json(OK(resultado.llenada ? 'Orden llena: la posición quedó ABIERTA.' : `Estado de la orden: ${resultado.estado}.`, resultado));
    } catch (error) { next(error); }
};

export const cerrar = async (req, res, next) => {
    try {
        const resultado = await GammaService.cerrar(req.params.id, req.body);
        res.status(200).json(OK('Posición de Gamma Scalping cerrada.', resultado));
    } catch (error) { next(error); }
};

export const ajustar = async (req, res, next) => {
    try {
        const resultado = await GammaService.ajustar(req.params.id, req.body);
        res.status(200).json(OK(resultado.rebalanceado
            ? (resultado.orden_acciones ? `Posición ajustada: orden de acciones enviada a ${resultado.orden_acciones.broker}.` : 'Posición ajustada (Gamma Scalped).')
            : resultado.mensaje, resultado));
    } catch (error) { next(error); }
};

export const seguimiento = async (req, res, next) => {
    try {
        const resultado = await GammaService.seguimiento(req.params.id, req.query);
        res.status(200).json(OK('Seguimiento de la posición de Gamma Scalping.', resultado));
    } catch (error) { next(error); }
};

export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones de Gamma Scalping.', await GammaService.listar(req.query))); }
    catch (error) { next(error); }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición de Gamma Scalping.', await GammaService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Posición de Gamma Scalping eliminada.', await GammaService.eliminar(req.params.id, req.query))); }
    catch (error) { next(error); }
};