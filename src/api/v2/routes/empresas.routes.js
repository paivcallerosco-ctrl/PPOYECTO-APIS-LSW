// ====================================================================================================
// ARCHIVO: routes/empresas.routes.js  →  RUTAS DE EMPRESAS
// DIRECCIÓN BASE: /api/v2/empresas  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as EmpresasController from '../controllers/empresas.controller.js';

const router = Router();

/**
 * @openapi
 * /empresas/{ticker}/nombre:
 *   get:
 *     tags: [Empresas]
 *     summary: Nombre de una empresa por su ticker (para el encabezado del Screener)
 *     description: >
 *       Le pregunta a Alpaca el nombre de la empresa y le quita lo que no es parte del nombre ("Common Stock",
 *       "Class A", "American Depositary Shares"...). Ej. TM → "Toyota Motor Corporation". Se guarda en memoria 7 días.
 *       Siempre usa Alpaca, aunque se elija otro broker (el nombre es el mismo).
 *     parameters:
 *       - { in: path, name: ticker, required: true, schema: { type: string }, example: TM }
 *     responses:
 *       200:
 *         description: "{ ticker, nombre, nombre_completo, bolsa, fuente, desde_memoria }"
 *       400:
 *         description: Ticker inválido
 *       404:
 *         description: Alpaca no tiene esa empresa
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
// Nombre de la empresa de un ticker (ej. AAPL → Apple Inc.), para el encabezado del Screener.
router.get('/:ticker/nombre', EmpresasController.getNombre);

export default router;
