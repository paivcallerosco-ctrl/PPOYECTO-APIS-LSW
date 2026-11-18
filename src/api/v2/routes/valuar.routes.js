import { Router } from 'express';
import * as ValuarController from '../controllers/valuar.controller.js';
const router = Router();

router.post('/', ValuarController.valuar);

export default router;
