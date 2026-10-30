import swaggerJSDoc from 'swagger-jsdoc';
import config from '../../../config/config.js';

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API',
            version: '1.0.0',
            description: 'API para valuación de opciones, Ratio Spreads, The Wheel y conexión con Alpaca.',
        },
        servers: [
            {
                url: `http://localhost:${config.PORT}${config.API_URL}`,
                description: 'Servidor Local (Desarrollo)',
            },
        ],
    },
    apis: ['./src/api/v1/routes/*.js'], // <-- Ruta corregida a v1
};

export const swaggerSpec = swaggerJSDoc(options);