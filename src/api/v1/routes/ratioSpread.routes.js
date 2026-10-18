import { Router } from 'express';
import * as RatioSpreadController from '../controllers/ratioSpread.controller.js';
import * as PosicionesController from '../controllers/ratioSpreadPosiciones.controller.js';
const router = Router();

// POST /estrategias/ratio-spread/analizar  (calcula sin guardar)
// OJO: las rutas fijas (/analizar y las futuras como /cadena/:ticker) van ANTES de las que usan /:id
router.post('/analizar', RatioSpreadController.analizar);

// POST /estrategias/ratio-spread/sugerir  (sugerencia de strikes)  // ← NUEVO (Fase 5)
router.post('/sugerir', RatioSpreadController.sugerir);              // ← NUEVO (Fase 5)

// CRUD de posiciones
router.get('/', PosicionesController.listar);
router.post('/', PosicionesController.crear);
router.post('/:id/ejecutar', PosicionesController.ejecutar);
router.get('/:id/seguimiento', PosicionesController.seguimiento);
// GET /estrategias/ratio-spread/cadena/:ticker?broker=&vencimiento=&tipo=
// OJO: ruta fija, debe ir ANTES de /:id
router.get('/cadena/:ticker', RatioSpreadController.getCadena);
router.get('/:id', PosicionesController.obtener);
router.put('/:id', PosicionesController.actualizar);
router.delete('/:id', PosicionesController.eliminar);

// CRUD del subdocumento piernas (cada cambio recalcula el análisis)
router.get('/:id/piernas', PosicionesController.listarPiernas);
router.post('/:id/piernas', PosicionesController.agregarPierna);
router.get('/:id/piernas/:piernaId', PosicionesController.obtenerPierna);
router.put('/:id/piernas/:piernaId', PosicionesController.actualizarPierna);
router.delete('/:id/piernas/:piernaId', PosicionesController.eliminarPierna);

export default router;