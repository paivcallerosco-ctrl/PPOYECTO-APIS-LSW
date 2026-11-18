import { Router } from 'express';
import * as HealthController from '../controllers/health.controller.js';
const router = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     tags:
 *       - Salud
 *     summary: Estado del servidor y de sus servicios
 *     description: >
 *       Informa si MongoDB está conectado y si Supabase tiene configuración (sin consultarlo).
 *       Que Supabase esté sin configurar se informa, pero no cambia el código de respuesta.
 *     responses:
 *       200:
 *         description: Todo en funcionamiento (status "ok", MongoDB conectado).
 *         content:
 *           application/json:
 *             example:
 *               message: Servicio en funcionamiento.
 *               data:
 *                 status: ok
 *                 uptime: 42
 *                 timestamp: '2026-10-18T17:00:00.000Z'
 *                 servicios:
 *                   mongodb: conectado
 *                   supabase: configurado
 *               success: true
 *               fail: false
 *       503:
 *         description: Servicio degradado (status "degradado", MongoDB desconectado).
 *         content:
 *           application/json:
 *             example:
 *               message: 'Servicio degradado: MongoDB no está conectado.'
 *               data:
 *                 status: degradado
 *                 uptime: 42
 *                 timestamp: '2026-10-18T17:00:00.000Z'
 *                 servicios:
 *                   mongodb: desconectado
 *                   supabase: sin configurar
 *               success: false
 *               fail: true
 */
router.get('/', HealthController.getHealth);

export default router;
