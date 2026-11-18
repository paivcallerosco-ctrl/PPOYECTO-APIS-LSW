// ====================================================================================================
// ARCHIVO: routes/noticias.routes.js  →  RUTAS DE NOTICIAS
// DIRECCIÓN BASE: /api/v2/noticias  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ====================================================================================================
import { Router } from 'express';
import * as NoticiasController from '../controllers/noticias.controller.js';

const router = Router();

/**
 * @openapi
 * /noticias:
 *   get:
 *     tags: [Noticias]
 *     summary: Noticias recientes de una empresa y su efecto en cada estrategia
 *     description: >
 *       Noticias de Alpaca (Benzinga, en inglés) clasificadas por palabras clave: tipo de evento
 *       (DIRECTIVOS, RESULTADOS, LEGAL, FUSIONES, CALIFICACION, PRODUCTO) y tono. Con eso calcula el nivel de
 *       actividad (ALTO, MEDIO, BAJO o SIN_NOTICIAS) y cómo afecta a cada estrategia: las que venden volatilidad
 *       (The Wheel, Ratio) se descartan o bajan con noticias fuertes; las que la compran (Gamma Scalping, Backspread) suben.
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: NVDA }
 *       - { in: query, name: horas, required: false, schema: { type: number, default: 72, maximum: 168 }, description: "Ventana hacia atrás" }
 *     responses:
 *       200:
 *         description: "{ ticker, resumen, efecto_por_estrategia, noticias }"
 *       400:
 *         description: Falta ticker u horas inválidas
 *       502:
 *         description: Alpaca no respondió
 *       503:
 *         description: Faltan las llaves de Alpaca en el .env
 */
// Noticias recientes de una empresa y si le ayudan o le pegan a cada estrategia.
router.get('/', NoticiasController.getNoticias);

export default router;