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