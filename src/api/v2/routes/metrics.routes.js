// ====================================================================================================
// ARCHIVO: routes/metrics.routes.js  →  RUTAS DE MÉTRICAS DE VARIAS PIERNAS
// DIRECCIÓN BASE: /api/v2/metrics  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// Calcula ganancia máxima, pérdida máxima, puntos de equilibrio y griegas de una posición con varias piernas.
// GET recibe las piernas en la URL (texto) y POST en el body (JSON); hacen lo mismo.
// ====================================================================================================
import { Router } from 'express';
import * as MultipiernaController from '../controllers/multipierna.controller.js';
const router = Router();

// GET /metrics?piernas=VENTA:CALL:100:1,COMPRA:CALL:110:2&precio_subyacente=100&T=0.25&...
router.get('/', MultipiernaController.getMetrics);
// POST /metrics  { piernas: [...], mercado: {...} }
router.post('/', MultipiernaController.postMetrics);

export default router;
