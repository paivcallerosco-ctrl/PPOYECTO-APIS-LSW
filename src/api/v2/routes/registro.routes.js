// ====================================================================================================
// ARCHIVO: routes/registro.routes.js  →  RUTAS DE REGISTRO DE USUARIOS
// DIRECCIÓN BASE: /api/v2/registro  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// ES PÚBLICA: index.js la monta ANTES de protegerEscrituras, por eso no pide token (si no, nadie podría registrarse).
// ====================================================================================================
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
