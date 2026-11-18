// ====================================================================================================
// ARCHIVO: routes/recommendSymbol.routes.js  →  RUTAS DE SÍMBOLO DE OPCIÓN RECOMENDADO
// DIRECCIÓN BASE: /api/v2/recommend-option-symbol  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// ====================================================================================================
import { Router } from 'express';
import * as RecommendController from '../controllers/recommendSymbol.controller.js';

const router = Router();

// POST /api/v2/recommend-option-symbol
// Dado ticker, tipo (call/put) y delta objetivo, regresa el contrato OCC con la delta más cercana (ej. AAPL261218C00250000).
router.post('/', RecommendController.recomendar);

export default router;
