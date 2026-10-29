import swaggerJSDoc from 'swagger-jsdoc';
import config from '../../../config/config.js';
import { API_URL_V2 } from '../routes/index.js';

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API v2',
            version: '2.0.0',
            description: 'Versión 2: recomendaciones por estrategia y PMCC con delta mínima de 0.80 en el LEAPS.',
        },
        servers: [
            {
                url: `http://localhost:${config.PORT}${API_URL_V2}`,
                description: 'Servidor Local (Desarrollo)',
            },
        ],
    },
    apis: ['./src/api/v2/routes/*.js'],
};

export const swaggerSpecV2 = swaggerJSDoc(options);
