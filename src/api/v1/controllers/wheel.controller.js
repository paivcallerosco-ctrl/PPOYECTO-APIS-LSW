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

export const ejecutar = async (req, res, next) => {
    try {
        // body opcional: { precio_limite: número | "BID" | "MID" }
        const resultado = await WheelService.ejecutar(req.params.id, req.body ?? {});
        res.status(200).json(OK('Orden enviada al broker.', resultado));
    }
    catch (error) { next(error); }
};

export const seguimiento = async (req, res, next) => {
    try {
        const resultado = await WheelService.seguimiento(req.params.id);
        res.status(200).json(OK('Seguimiento de la orden.', resultado));
    } catch (error) { next(error); }
};

export const estadoEnVivo = async (req, res, next) => {
    try {
        const resultado = await WheelService.estadoEnVivo(req.params.ciclo_id);
        res.status(200).json(OK('Estado en vivo calculado.', resultado));
    } catch (error) {
        next(error);
    }
};

export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición obtenida.', await WheelService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Posición eliminada.', await WheelService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};

export const eliminarCiclo = async (req, res, next) => {
    try { res.status(200).json(OK('Ciclo eliminado.', await WheelService.eliminarCiclo(req.params.ciclo_id))); }
    catch (error) { next(error); }
};

export const cerrar = async (req, res, next) => {
    try { res.status(200).json(OK('Cierre de la opción.', await WheelService.cerrar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

export const rolar = async (req, res, next) => {
    try { res.status(200).json(OK('Rol de la opción.', await WheelService.rolar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

// GET = vista previa (no cambia nada); POST = aplica /avanzar a lo que encuentre
export const detectar = async (req, res, next) => {
    try {
        const aplicar = req.method === 'POST';
        const resultado = await WheelService.detectarEventos({ aplicar });
        res.status(200).json(OK(aplicar ? 'Eventos de Alpaca aplicados.' : 'Eventos de Alpaca (vista previa).', resultado));
    } catch (error) { next(error); }
};

export const sincronizar = async (req, res, next) => {
    try { res.status(200).json(OK('Comparación con Alpaca.', await WheelService.sincronizar())); }
    catch (error) { next(error); }
};