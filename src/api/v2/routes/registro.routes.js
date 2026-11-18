import { Router } from 'express';
import { postRegistro } from '../controllers/registro.controller.js';

const router = Router();

/**
 * @openapi
 * /registro:
 *   post:
 *     tags: [Auth]
 *     summary: Crear cuenta (registro público, sin token) en Supabase o MongoDB
 *     description: >
 *       La base se elige con la cabecera x-database (supabase por defecto | mongo). La contraseña se guarda con bcrypt.
 *       Regresa el usuario (sin contraseña) y un token, igual que POST /auth.
 *     parameters:
 *       - { in: header, name: x-database, schema: { type: string, enum: [supabase, mongo], default: supabase } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [nombre, email, password]
 *             properties:
 *               nombre: { type: string, example: Luis }
 *               email: { type: string, example: luis@correo.com }
 *               password: { type: string, minLength: 6, example: MiClave123 }
 *     responses:
 *       201: { description: "Cuenta creada: { usuario, base_datos, token }" }
 *       400: { description: Datos inválidos }
 *       409: { description: Ya existe una cuenta con ese correo en esa base }
 */
router.post('/', postRegistro);

export default router;
