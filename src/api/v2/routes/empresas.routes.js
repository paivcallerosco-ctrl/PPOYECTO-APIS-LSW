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
router.get('/:ticker/nombre', EmpresasController.getNombre);

export default router;
