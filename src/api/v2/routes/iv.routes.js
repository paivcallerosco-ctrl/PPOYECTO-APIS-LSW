import { Router } from 'express';
import * as IvController from '../controllers/iv.controller.js';
const router = Router();

router.post('/', IvController.calcularIV);

export default router;
