import * as MultipiernaServices from '../services/multipierna.service.js';
import { OK } from '../../../middlewares/resp.handler.js';

//GET - métricas de una posición (piernas y mercado por query)
export const getMetrics = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMetricas(MultipiernaServices.entradaDesdeQuery(req.query));
    res.status(200).json(OK('Métricas calculadas.', datos));
  } catch (error) {
    next(error);
  }
};

//POST - equivalente de GET /metrics con piernas y mercado en el body
export const postMetrics = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMetricas(MultipiernaServices.entradaDesdeBody(req.body));
    res.status(200).json(OK('Métricas calculadas.', datos));
  } catch (error) {
    next(error);
  }
};

//GET - matriz de P/L (piernas y mercado por query)
export const getPayoffMatrix = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMatrizPayoff(MultipiernaServices.entradaDesdeQuery(req.query));
    res.status(200).json(OK('Matriz de P/L calculada.', datos));
  } catch (error) {
    next(error);
  }
};

//POST - equivalente de GET /payoff-matrix con piernas y mercado en el body
export const postPayoffMatrix = async (req, res, next) => {
  try {
    const datos = MultipiernaServices.calcularMatrizPayoff(MultipiernaServices.entradaDesdeBody(req.body));
    res.status(200).json(OK('Matriz de P/L calculada.', datos));
  } catch (error) {
    next(error);
  }
};
