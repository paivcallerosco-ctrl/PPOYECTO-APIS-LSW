// ====================================================================================================
// ARCHIVO: routes/etiquetas.routes.js  →  RUTAS DE ETIQUETAS ("CATÁLOGO DE CATÁLOGOS")
// DIRECCIÓN BASE: /api/v2/etiquetas  (se "monta" en routes/index.js; aquí solo va lo que sigue después de esa base)
// QUÉ HACE UN ARCHIVO DE RUTAS: es el "menú" de la API. Cada línea router.get/post/put/delete(ruta, función) dice:
//   "cuando llegue este MÉTODO a esta RUTA, llama a esta función del controlador".
//   GET = leer, POST = crear o calcular, PUT = actualizar, DELETE = borrar.
//   :id, :ticker... = pedazo variable de la URL; el controlador lo lee en req.params.id, req.params.ticker...
// POR QUÉ SEPARADO: la ruta no hace cuentas ni toca la base; solo conecta URL → controlador → service.
// EL ORDEN IMPORTA: Express revisa las rutas de arriba hacia abajo y usa la PRIMERA que coincide;
//   por eso las rutas fijas (ej. /sincronizar) van antes que las variables (/:id), si no "sincronizar" se tomaría como id.
// ====================================================================================================
import { Router } from 'express';
import * as EtiquetasController from '../controllers/etiquetas.controller.js';
const router = Router();

// Lista todas las etiquetas (configuración que no es secreta, guardada en Mongo).
router.get('/', EtiquetasController.listar);

// /clave/:clave ANTES de /:id
router.get('/clave/:clave', EtiquetasController.obtenerPorClave);

// CRUD normal por id de Mongo.
router.get('/:id', EtiquetasController.obtener);
router.post('/', EtiquetasController.crear);
router.put('/:id', EtiquetasController.actualizar);
router.delete('/:id', EtiquetasController.eliminar);

export default router;
