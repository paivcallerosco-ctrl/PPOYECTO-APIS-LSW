// ====================================================================================================
// ARCHIVO: routes/recomendaciones.routes.js  →  RUTAS DE RECOMENDACIONES
// DIRECCIÓN BASE: /api/v2/recomendaciones  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as RecomendacionesController from '../controllers/recomendaciones.controller.js';

const router = Router();

/**
 * @openapi
 * /recomendaciones:
 *   get:
 *     tags: [Recomendaciones]
 *     summary: Las mejores empresas por estrategia, en 3 modos (libre, por estrategia o por empresa)
 *     description: >
 *       Modo LIBRE (sin parámetros): las 5 mejores empresas de cada estrategia (PMCC, Gamma Scalping, The Wheel y
 *       Ratio/Backspread). Modo ESTRATEGIA (?estrategia=): solo esa estrategia, con el mismo cálculo del modo libre.
 *       Modo EMPRESA (?ticker=): qué estrategias le quedan a esa empresa, con el contrato sugerido, y por qué las
 *       demás no (motivos de cada recomendador). Se puede combinar ?ticker= con ?estrategia= para evaluar solo una.
 *       Los resultados se guardan en memoria (5 minutos con el mercado abierto y 1 hora cerrado). Cada actualización
 *       baja también las noticias de las últimas 72 h (siempre Alpaca/Benzinga, incluso al seleccionar Webull): The Wheel descarta las empresas con noticias
 *       fuertes o negativas. Datos del plan gratuito de Alpaca: acciones del feed IEX y opciones del feed indicative.
 *     parameters:
 *       - in: query
 *         name: estrategia
 *         required: false
 *         schema: { type: string, enum: [pmcc, gamma_scalping, wheel, ratio_backspread] }
 *         description: "Modo ESTRATEGIA. También acepta gamma, ratio, backspread y the_wheel."
 *       - in: query
 *         name: ticker
 *         required: false
 *         schema: { type: string }
 *         example: NVDA
 *         description: Modo EMPRESA.
 *       - in: query
 *         name: refrescar
 *         required: false
 *         schema: { type: boolean }
 *         description: Opcional. true fuerza un cálculo nuevo en vez de usar la memoria.
 *     responses:
 *       200:
 *         description: >
 *           Siempre trae modo (LIBRE, ESTRATEGIA o EMPRESA), broker (broker de operaciones),
 *           fuente_noticias (alpaca o null si falló el proveedor), actualizado_en y proxima_actualizacion.
 *           LIBRE/ESTRATEGIA: por estrategia la lista "empresas" (ticker, puntaje, motivo, contrato sugerido, noticias
 *           y body_para_guardar), descartadas y noticias_relevantes. EMPRESA: estrategias_aptas (con detalle y efecto
 *           de noticias) y estrategias_no_aptas (con motivos).
 *       400:
 *         description: estrategia o ticker inválidos
 *       404:
 *         description: Alpaca no tiene precio para ese ticker
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
// Las mejores empresas por estrategia, en 3 modos: libre, por estrategia (?estrategia=pmcc...) o por empresa (?ticker=AAPL).
router.get('/', RecomendacionesController.getRecomendaciones);

export default router;