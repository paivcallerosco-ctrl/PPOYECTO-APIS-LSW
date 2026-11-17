import { OK } from '../../../middlewares/resp.handler.js';
import * as MercadoService from '../services/mercado.service.js';

export const getBarras = async (req, res, next) => {
    try {
        res.status(200).json(OK('Velas diarias de la empresa.', await MercadoService.obtenerBarras(req.query)));
    } catch (error) {
        next(error);
    }
};

// GET /mercado/mapa: cómo van ~110 empresas grandes (y las de la base), por sector, para el mapa de calor de la PWA
export const getMapa = async (req, res, next) => {
    try {
        const { obtenerMapa } = await import('../services/mapaMercado.service.js');
        res.status(200).json(OK('Mapa del mercado.', await obtenerMapa(req.query)));
    } catch (error) {
        next(error);
    }
};

// GET /mercado/diagnostico?ticker=TSLA&broker=webull: revisa paso por paso si el broker da lo que piden las recomendaciones
export const getDiagnostico = async (req, res, next) => {
    try {
        const { diagnosticar } = await import('../services/diagnostico.service.js');
        res.status(200).json(OK('Diagnóstico de datos del broker.', await diagnosticar(req.query)));
    } catch (error) {
        next(error);
    }
};
