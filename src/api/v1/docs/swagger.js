import swaggerJSDoc from 'swagger-jsdoc';
import config from '../../../config/config.js';

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API',
            version: '1.0.0',
            description: 'API para valuación de opciones, Ratio Spreads, The Wheel y conexión con Alpaca.\n\n'
                + '**Autenticación:** las rutas que mandan órdenes o cambian datos (POST, PUT, DELETE) piden un token. '
                + 'Sácalo con POST /auth, dale al botón **Authorize** y pégalo. Las de cálculo (/analizar, /optimizar, '
                + '/sugerir, /quant, /metrics, /payoff-matrix) y todas las GET son libres.\n\n'
                + '**Cabeceras opcionales:** x-broker (alpaca | webull | ibkr), x-mode (online | offline: solo base local) y '
                + 'x-database (supabase | mongo, para /usuarios y /auth).',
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
    // Rutas con comentarios @openapi + la documentación de las rutas generales
    apis: ['./src/api/v1/routes/*.js', './src/api/v1/docs/*.openapi.js'],
};

export const swaggerSpec = swaggerJSDoc(options);