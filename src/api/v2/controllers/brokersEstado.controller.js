import { estadoBrokers } from '../services/brokersEstado.service.js';

// GET /brokers. Respuesta con la misma forma que el resto de la API: { message, data, success, fail }
export const getBrokers = (req, res, next) => {
    try {
        const actual = String(req.headers['x-broker'] ?? 'alpaca').trim().toLowerCase() || 'alpaca';
        res.status(200).json({ message: 'Brokers disponibles.', data: estadoBrokers(actual), success: true, fail: false });
    } catch (error) { next(error); }
};
