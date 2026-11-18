import { Router } from 'express';
import * as OrdersController from '../controllers/orders.controller.js';
const router = Router();

// GET /api/v2/orders?broker=alpaca&status=all&after=2026-01-01&until=2026-12-31
router.get('/', OrdersController.listarOrdenes);

// GET /api/v2/orders/:id
router.get('/:id', OrdersController.getOrden);

// DELETE /api/v2/orders/:id
router.delete('/:id', OrdersController.cancelarOrden);

export default router;
