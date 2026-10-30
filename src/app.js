import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import { monitoreo } from './middlewares/monitor.middleware.js';
//FIC: imports Middlewares
import { FAIL } from './middlewares/resp.handler.js'; 
//FIC: Config para variables de entorno
import config from './config/config.js';
import './config/database.config.js';
//FIC: imports Routes
import routeAPI from "./api/v1/routes/index.js";
import routeAPIv2, { API_URL_V2 } from "./api/v2/routes/index.js";
//Swagger
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './api/v1/docs/swagger.js';
import { swaggerSpecV2 } from './api/v2/docs/swagger.js';
import { iniciarActualizacionesAutomaticas } from './api/v1/services/recomendaciones.service.js';

//FIC: Declaramos la constante app igualandola a express
const app = express();
//FIC: Settings
app.set('port', config.PORT);
app.use(monitoreo);
//FIC: Middlewares generales
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
//FIC: Routes
const api = config.API_URL;
// Fase 8 - Swagger UI
app.use(`${api}/api-docs`, swaggerUi.serveFiles(swaggerSpec), swaggerUi.setup(swaggerSpec));
app.use(`${API_URL_V2}/api-docs`, swaggerUi.serveFiles(swaggerSpecV2), swaggerUi.setup(swaggerSpecV2));
app.get(`${api}`, (req,res)=>{
    res.send(
        `<h1>RESTful running in root</h1> <p> options_pwa: <b>${api}/api-docs</b> for more information.</p>`
    );
})

//FIC: Routes
routeAPI(app);
routeAPIv2(app);
// 404 en JSON para rutas que no existen
app.use((req, res) => {
  res.status(404).json(FAIL(`Ruta no encontrada: ${req.method} ${req.originalUrl}`));
});

// Middleware para el manejo de errores
app.use((err, req, res, next) => {
  let status = 500;
  let message = 'Error interno del servidor.';

  if (err.isBoom) {
    status = err.output.statusCode;
    message = err.output.payload.message;
  } else if (err.type === 'entity.parse.failed') {
    // Body con JSON mal formado
    status = 400;
    message = 'El cuerpo de la petición no es un JSON válido.';
  } else if (err.name === 'CastError' || err.name === 'ValidationError') {
    // Errores de Mongoose: id inválido o datos que no cumplen el esquema
    status = 400;
    message = err.message;
  } else if (err.status >= 400 && err.status < 500) {
    status = err.status;
    message = err.message;
  }

  if (status >= 500) console.error(err);
  res.status(status).json(FAIL(message));
});
// Iniciar el servicio de recomendaciones en segundo plano
iniciarActualizacionesAutomaticas();
// Export App
export default app;