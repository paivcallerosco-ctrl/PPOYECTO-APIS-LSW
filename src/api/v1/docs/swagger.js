import swaggerJSDoc from 'swagger-jsdoc';
import config from '../../../config/config.js';
import fs from 'fs';
import path from 'path';

// Usamos process.cwd() que apunta a la raíz del proyecto
const pkgPath = path.join(process.cwd(), 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API',
            version: pkg.version || '1.0.0',
            description: 'API para valuación de opciones, Ratio Spreads y conexión con Alpaca.',
        },
        servers: [
            {
                url: `http://localhost:${config.PORT}${config.API_URL}`,
                description: 'Servidor Local (Desarrollo)',
            },
        ],
    },
    // Busca los comentarios @openapi en todos los archivos de rutas
    apis: ['./src/api/v1/routes/*.js'], 
};

export const swaggerSpec = swaggerJSDoc(options);