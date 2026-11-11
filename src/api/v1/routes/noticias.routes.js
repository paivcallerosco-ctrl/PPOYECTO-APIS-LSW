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
router.get('/', NoticiasController.getNoticias);

export default router;