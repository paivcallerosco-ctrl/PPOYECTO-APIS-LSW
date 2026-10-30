import { Router } from 'express';
import * as CoberturasController from '../controllers/coberturas.controller.js';

const router = Router();

router.post('/protective-put', CoberturasController.postProtectivePut);
router.post('/collar-spread', CoberturasController.postCollarSpread);

export default router;
