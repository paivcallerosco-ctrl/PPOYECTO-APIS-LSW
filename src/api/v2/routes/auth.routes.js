import { Router } from 'express';
import * as AuthController from '../controllers/auth.controller.js';
import { requiereToken } from '../../../middlewares/auth.middleware.js';

const router = Router();

/**
 * @openapi
 * /auth:
 *   post:
 *     tags: [Autenticación]
 *     summary: Inicia sesión y regresa un token JWT
 *     description: >
 *       Compara email y password (bcrypt) contra los usuarios de Supabase (o de MongoDB con la cabecera
 *       x-database: mongo). El token se manda como "Authorization: Bearer <token>" en las rutas que mandan órdenes
 *       o cambian datos (POST, PUT, DELETE). En Swagger: botón "Authorize" y pega solo el token.
 *     security: []
 *     parameters:
 *       - { in: header, name: x-database, schema: { type: string, enum: [supabase, mongo], default: supabase } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, example: "ivan.crud@mail.com" }
 *               password: { type: string, example: "secreto1" }
 *     responses:
 *       200: { description: "{ token, tipo, expira_en, usuario }" }
 *       400: { description: Falta email o password }
 *       401: { description: Email o password incorrectos }
 *       503: { description: Falta JWT_SECRET en el .env del servidor }
 */
router.post('/', AuthController.login);

/**
 * @openapi
 * /auth/yo:
 *   get:
 *     tags: [Autenticación]
 *     summary: Dice a quién pertenece el token (para probar que funciona)
 *     responses:
 *       200: { description: "{ id, email, nombre, base_datos, expira_en }" }
 *       401: { description: Sin token, token inválido o vencido }
 */
router.get('/yo', requiereToken, AuthController.yo);

export default router;
