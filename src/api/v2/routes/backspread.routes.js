
import express from 'express';

import {
    analizar,
    crear,
    listar,
    obtener,
    actualizar,
    eliminar,
} from '../controllers/backspread.controller.js';

const router = express.Router();

// Análisis cuantitativo
router.post('/analizar', analizar);

// CRUD
router.post('/', crear);
router.get('/', listar);
router.get('/:id', obtener);
router.put('/:id', actualizar);
router.delete('/:id', eliminar);

export default router;
