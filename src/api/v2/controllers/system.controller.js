// =====================================================================================================
// ARCHIVO: controllers/system.controller.js  →  CONTROLADOR DE SISTEMA (DOCUMENTACIÓN Y RESUMEN)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { OK } from '../../../middlewares/resp.handler.js';
import { swaggerSpecV2 as swaggerSpec } from '../../v2/docs/swagger.js'; // /sp vive en /api/v2: contrato de v2
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

// GET /sp/json
// GET /sp/json: el contrato OpenAPI (Swagger) de v2 en JSON.
export const getJson = (req, res) => {
    res.status(200).json(swaggerSpec);
};

// GET /sp/v1
// GET /sp/v1: resumen del sistema (rutas, base de datos).
export const getSummary = (req, res) => {
    // Leemos el package.json desde la raíz del proyecto
    const pkgPath = path.join(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

    // Extraemos solo los nombres de las rutas disponibles
    const rutas = Object.keys(swaggerSpec.paths || {});

    res.status(200).json(OK('Resumen del sistema', {
        nombre: pkg.name,
        version: pkg.version,
        entorno: process.env.NODE_ENV || 'development',
        estado_mongodb: mongoose.connection.readyState === 1 ? 'conectado' : 'desconectado',
        total_rutas: rutas.length,
        rutas_disponibles: rutas.sort()
    }));
};
