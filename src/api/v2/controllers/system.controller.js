import { OK } from '../../../middlewares/resp.handler.js';
import { swaggerSpecV2 as swaggerSpec } from '../../v2/docs/swagger.js'; // /sp vive en /api/v2: contrato de v2
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

// GET /sp/json
export const getJson = (req, res) => {
    res.status(200).json(swaggerSpec);
};

// GET /sp/v1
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
