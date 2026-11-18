import { Router } from 'express';
import { renderPrometheus, resumenUso } from '../../../middlewares/monitor.middleware.js';
import { OK } from '../../../middlewares/resp.handler.js';

const router = Router();

/**
 * @openapi
 * /monitor/metrics:
 *   get:
 *     tags: [Monitoreo]
 *     summary: Métricas en formato Prometheus
 *     responses:
 *       200:
 *         description: Texto plano con métricas
 */
router.get('/metrics', (req, res) => {
    res.type('text/plain; version=0.0.4; charset=utf-8').send(renderPrometheus());
});

/**
 * @openapi
 * /monitor/uso:
 *   get:
 *     tags: [Monitoreo]
 *     summary: Analítica de uso por endpoint
 *     responses:
 *       200:
 *         description: Resumen de uso
 */
router.get('/uso', (req, res) => {
    res.status(200).json(OK('Analítica de uso.', resumenUso()));
});

export default router;
