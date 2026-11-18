// ====================================================================================================
// ARCHIVO: routes/usuarios.routes.js  →  RUTAS DE USUARIOS
// DIRECCIÓN BASE: /api/v2/usuarios  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// LOS BLOQUES /** @openapi ... */: no son código, son la documentación que lee swagger-jsdoc (docs/swagger.js)
//   para armar la página /api/v2/api-docs. Ahí se ve cada ruta, qué recibe y qué contesta.
// La cabecera x-database decide la base: supabase (por defecto) o mongo.
// ====================================================================================================
import { Router } from 'express';
import * as UsuariosController from '../controllers/usuarios.controller.js';
const router = Router();

/**
 * @openapi
 * /usuarios:
 *   get:
 *     tags: [Usuarios]
 *     summary: Obtiene todos los usuarios
 *     parameters:
 *       - in: header
 *         name: x-database
 *         schema: { type: string, enum: [mongo, supabase] }
 *         description: Elige la base de datos (por defecto supabase)
 *     responses:
 *       200:
 *         description: Lista de usuarios obtenida con éxito
 */
router.get('/', UsuariosController.getUsuariosList);

/**
 * @openapi
 * /usuarios/{id}:
 *   get:
 *     tags: [Usuarios]
 *     summary: Obtiene un usuario por su ID
 *     parameters:
 *       - in: header
 *         name: x-database
 *         schema: { type: string, enum: [mongo, supabase] }
 *         description: Elige la base de datos (por defecto supabase)
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Usuario encontrado
 *       404:
 *         description: Usuario no encontrado
 */
router.get('/:id', UsuariosController.getUsuarioItem);

/**
 * @openapi
 * /usuarios:
 *   post:
 *     tags: [Usuarios]
 *     summary: Crea un nuevo usuario
 *     parameters:
 *       - in: header
 *         name: x-database
 *         schema: { type: string, enum: [mongo, supabase] }
 *         description: Elige la base de datos (por defecto supabase)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               nombre: { type: string }
 *               email: { type: string }
 *               password: { type: string }
 *     responses:
 *       201:
 *         description: Usuario creado
 */
router.post('/', UsuariosController.createUsuario);

/**
 * @openapi
 * /usuarios/{id}:
 *   put:
 *     tags: [Usuarios]
 *     summary: Actualiza un usuario
 *     parameters:
 *       - in: header
 *         name: x-database
 *         schema: { type: string, enum: [mongo, supabase] }
 *         description: Elige la base de datos (por defecto supabase)
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Usuario actualizado
 */
router.put('/:id', UsuariosController.updateUsuario);

/**
 * @openapi
 * /usuarios/{id}:
 *   delete:
 *     tags: [Usuarios]
 *     summary: Elimina un usuario
 *     parameters:
 *       - in: header
 *         name: x-database
 *         schema: { type: string, enum: [mongo, supabase] }
 *         description: Elige la base de datos (por defecto supabase)
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Usuario eliminado
 */
router.delete('/:id', UsuariosController.deleteUsuario);

export default router;