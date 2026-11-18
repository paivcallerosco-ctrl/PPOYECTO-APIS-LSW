// =====================================================================================================
// ARCHIVO: docs/swagger.js  →  CONFIGURACIÓN DE SWAGGER (LA PÁGINA /api/v2/api-docs)
// QUÉ HACE: swagger-jsdoc lee los comentarios @openapi de las rutas y arma la documentación interactiva.
// =====================================================================================================
import swaggerJSDoc from 'swagger-jsdoc';
// Swagger de la v2: TODAS las rutas actuales (comentarios @openapi de src/api/v2/routes).
import config from '../../../config/config.js';

// openapi 3.0.0 = versión del formato OpenAPI. bearerAuth = el token JWT que se manda como "Authorization: Bearer ...".
const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Options Quant API (v2)',
            version: '2.0.0',
            description: 'Versión 2 (actual): API para valuación de opciones, Ratio Spreads, The Wheel y conexión con Alpaca.\n\n'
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
                url: `http://localhost:${config.PORT}/api/v2`,
                description: 'Servidor Local (Desarrollo) - v2',
            },
        ],
    },
    // Rutas con comentarios @openapi + la documentación de las rutas generales
    apis: ['./src/api/v2/routes/*.js', './src/api/v2/docs/*.openapi.js'],
};

export const swaggerSpecV2 = swaggerJSDoc(options);