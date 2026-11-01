import { Router } from 'express';
import * as RecomendacionesController from '../controllers/recomendaciones.controller.js';

const router = Router();

/**
 * @openapi
 * /recomendaciones:
 *   get:
 *     tags: [Recomendaciones]
 *     summary: Las 5 mejores empresas para cada estrategia, sin parámetros
 *     description: >
 *       Calcula en segundo plano y guarda en memoria las recomendaciones de cada estrategia
 *       (cada 5 minutos con el mercado abierto y cada hora con el mercado cerrado). Cada petición
 *       responde con lo guardado; solo la primera después de arrancar el servidor espera el cálculo.
 *       Hoy incluye PMCC y Gamma Scalping; wheel y ratio_backspread aparecen en "pendientes".
 *       Datos del plan gratuito de Alpaca: acciones del feed IEX y opciones del feed indicative.
 *     parameters:
 *       - in: query
 *         name: refrescar
 *         required: false
 *         schema: { type: boolean }
 *         description: Opcional. true fuerza un cálculo nuevo en vez de usar la memoria.
 *     responses:
 *       200:
 *         description: >
 *           actualizado_en, mercado_abierto, proxima_actualizacion y, por estrategia, la lista "empresas"
 *           (ticker, puntaje, motivo, contrato sugerido y body_para_guardar).
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
router.get('/', RecomendacionesController.getRecomendaciones);

export default router;
