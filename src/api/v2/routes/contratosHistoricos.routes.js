import { Router } from 'express';
import * as ContratosHistoricosController from '../controllers/contratosHistoricos.controller.js';

const router = Router();

/**
 * @openapi
 * /contratos-historicos:
 *   get:
 *     tags: [Mercado]
 *     summary: Contrato exacto (y su prima real de ese día) de cada señal de compra o venta de la bitácora
 *     description: >
 *       Para cada señal (fecha, compra o venta, precio de la acción) busca en Alpaca el contrato que existía ese día,
 *       aunque ya haya vencido (status=inactive, historia desde feb 2024): CALL para compra y PUT para venta, el strike
 *       más cercano al precio y el vencimiento más cercano a 30 días. Regresa el símbolo OCC, strike, vencimiento y la
 *       prima de cierre de ese día. Las señales anteriores a feb 2024 regresan exacto=false (la PWA muestra strike ≈).
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: TSLA }
 *       - { in: query, name: senales, required: true, schema: { type: string }, example: "2024-06-14|compra|178.5,2024-07-02|venta|231.1", description: "fecha|compra o venta|precio, separadas por coma (máx. 40)" }
 *     responses:
 *       200:
 *         description: "{ ticker, desde, total, contratos: [{ fecha, tipo, precio, exacto, simbolo, tipo_opcion, strike, vencimiento, prima, fecha_prima }] }"
 *       400:
 *         description: Ticker o señales inválidos
 *       502:
 *         description: Alpaca no respondió
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
router.get('/', ContratosHistoricosController.getContratosHistoricos);

export default router;
