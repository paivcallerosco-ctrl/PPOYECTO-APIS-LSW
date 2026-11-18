import { Router } from 'express';
import * as MercadoController from '../controllers/mercado.controller.js';

const router = Router();

/**
 * @openapi
 * /mercado/barras:
 *   get:
 *     tags: [Mercado]
 *     summary: Velas diarias (OHLCV) de una empresa para la gráfica de la PWA
 *     description: >
 *       Pide las barras diarias al broker (sin x-broker, Alpaca con feed IEX) y las regresa de la más vieja a la más
 *       nueva. Las usa la gráfica de velas del screener (pwa/).
 *     parameters:
 *       - { in: query, name: ticker, required: true, schema: { type: string }, example: TSLA }
 *       - { in: query, name: dias, required: false, schema: { type: integer, default: 200, minimum: 20, maximum: 500 }, description: "Días hábiles" }
 *     responses:
 *       200:
 *         description: "{ ticker, broker, temporalidad, total, ultima_barra, barras: [{ t, o, h, l, c, v }] }"
 *       400:
 *         description: Falta ticker, ticker inválido o dias fuera de rango
 *       404:
 *         description: El broker no tiene barras de ese ticker
 *       503:
 *         description: Faltan las llaves del broker en el .env
 */
router.get('/barras', MercadoController.getBarras);

/**
 * @openapi
 * /mercado/mapa:
 *   get:
 *     tags: [Mercado]
 *     summary: Mapa del mercado (estilo Finviz) con ~110 empresas grandes por sector
 *     description: >
 *       Una sola petición en lote de velas diarias. Por empresa regresa precio, cambio de 1 día, 1 semana y 1 mes y el
 *       volumen promedio en dólares de 20 días (tamaño del cuadro). Incluye las empresas dadas de alta en /underlyings.
 *       Se guarda 5 minutos por broker; refrescar=true lo recalcula.
 *     parameters:
 *       - { in: query, name: refrescar, required: false, schema: { type: boolean } }
 *     responses:
 *       200:
 *         description: "{ actualizado_en, broker, total, suben, bajan, sectores: [...], empresas: [{ ticker, nombre, sector, precio, cambio_1d, cambio_1s, cambio_1m, volumen_usd }] }"
 *       503:
 *         description: Faltan las llaves del broker en el .env
 */
router.get('/mapa', MercadoController.getMapa);

/**
 * @openapi
 * /mercado/diagnostico:
 *   get:
 *     tags: [Mercado]
 *     summary: Revisa paso por paso si el broker entrega lo que necesitan las recomendaciones
 *     description: >
 *       Llaves (solo si existen, nunca su valor), cuenta, precio, velas de 2 años, cadena de opciones (cuántos contratos
 *       traen bid/ask, griegas e IV), noticias, datos con respaldo de Alpaca y el resultado del recomendador para la
 *       empresa. Se puede abrir directo en el navegador: el broker va en ?broker= (o en la cabecera x-broker).
 *     parameters:
 *       - { in: query, name: ticker, required: false, schema: { type: string, default: TSLA } }
 *       - { in: query, name: broker, required: false, schema: { type: string, enum: [alpaca, webull, ibkr] } }
 *     responses:
 *       200:
 *         description: "{ broker, ticker, resultado, pasos: [{ paso, ok, ms, error?, ... }] }"
 */
router.get('/diagnostico', MercadoController.getDiagnostico);

export default router;
