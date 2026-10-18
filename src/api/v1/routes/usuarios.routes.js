import { Router } from 'express';
import * as UsuariosController from '../controllers/usuarios.controller.js';
const router = Router();

// GET
router.get('/', UsuariosController.getUsuariosList);
router.get('/:id', UsuariosController.getUsuarioItem);

// POST
router.post('/', UsuariosController.createUsuario);

// PUT
router.put('/:id', UsuariosController.updateUsuario);

// DELETE
router.delete('/:id', UsuariosController.deleteUsuario);

export default router;