import { Router } from 'express';
import * as RecommendController from '../controllers/recommendSymbol.controller.js';

const router = Router();

// POST /api/v1/recommend-option-symbol
router.post('/', RecommendController.recomendar);

export default router;
