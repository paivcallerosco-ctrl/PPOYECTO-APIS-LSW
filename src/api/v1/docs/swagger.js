import swaggerJSDoc from 'swagger-jsdoc';
import config from '../../../config/config.js';

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API',
            version: '1.0.0',
            description: 'Versión 1 (anterior). Solo quedan /health y /auth. Todo lo actual (estrategias, datos en vivo, '
                + 'brokers, usuarios y catálogos) está en la versión 2: **/api/v2/api-docs**.\n\n'
                + 'El token de POST /auth sirve también en /api/v2.',
        },
        components: {
            securitySchemes: {
                bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
            },
        },
        // Swagger UI manda el token en todas las peticiones; las rutas libres simplemente lo ignoran
        security: [{ bearerAuth: [] }],
        servers: [
            {
                url: `http://localhost:${config.PORT}${config.API_URL}`,
                description: 'Servidor Local (Desarrollo)',
            },
        ],
    },
    // v1 solo documenta lo que sigue montado en /api/v1 (health y auth)
    apis: ['./src/api/v2/routes/health.routes.js', './src/api/v2/routes/auth.routes.js'],
};

export const swaggerSpec = swaggerJSDoc(options);