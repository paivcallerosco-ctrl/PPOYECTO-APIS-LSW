import { Router } from 'express';
import * as BrokersController from '../controllers/brokersEstado.controller.js';

const router = Router();

/**
 * @openapi
 * /brokers:
 *   get:
 *     tags: [Broker]
 *     summary: Brokers que puede usar la API y si están configurados (para el selector de la PWA)
 *     description: >
 *       Solo revisa el .env; no llama a ningún broker ni regresa llaves. Para usar uno, manda la cabecera
 *       x-broker (alpaca | webull | ibkr). Sin cabecera se usa Alpaca.
 *     responses:
 *       200:
 *         description: "{ actual, brokers: [{ id, nombre, configurado, modo, falta }] }"
 */
router.get('/', BrokersController.getBrokers);

export default router;
