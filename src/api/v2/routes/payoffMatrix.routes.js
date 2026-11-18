// ====================================================================================================
// ARCHIVO: routes/payoffMatrix.routes.js  →  RUTAS DE MATRIZ DE GANANCIA (PAYOFF)
// DIRECCIÓN BASE: /api/v2/payoff-matrix  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// Tabla de ganancia/pérdida: filas = precios posibles del subyacente, columnas = días que pasan (eje=DIAS) o cambios de IV.
// ====================================================================================================
import { Router } from 'express';
import * as MultipiernaController from '../controllers/multipierna.controller.js';
const router = Router();

// GET /payoff-matrix?piernas=...&precio_subyacente=100&T=0.25&...&eje=DIAS
router.get('/', MultipiernaController.getPayoffMatrix);
// POST /payoff-matrix  { piernas: [...], mercado: {...}, eje, puntos, columnas, cambios }
router.post('/', MultipiernaController.postPayoffMatrix);

export default router;
