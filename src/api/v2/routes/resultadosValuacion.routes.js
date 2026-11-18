// ====================================================================================================
// ARCHIVO: routes/resultadosValuacion.routes.js  →  RUTAS DE RESULTADOS DE VALUACIÓN
// DIRECCIÓN BASE: /api/v2/resultados-valuacion  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// CRUD de precios teóricos ya calculados (Black-Scholes, binomial...) guardados en la base.
// ====================================================================================================
import { Router } from 'express';
import * as ResultadosController from '../controllers/resultadosValuacion.controller.js';
const router = Router();

// GET
router.get('/', ResultadosController.getResultadosList);
router.get('/:id', ResultadosController.getResultadoItem);

// POST
router.post('/', ResultadosController.createResultado);

// PUT
router.put('/:id', ResultadosController.updateResultado);

// DELETE
router.delete('/:id', ResultadosController.deleteResultado);

export default router;
