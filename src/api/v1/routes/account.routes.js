import { Router } from 'express';
import * as AccountController from '../controllers/account.controller.js';
const router = Router();

// GET /api/v1/account?broker=alpaca
router.get('/', AccountController.getCuenta);

export default router;
