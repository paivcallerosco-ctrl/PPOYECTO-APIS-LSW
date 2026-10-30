import express from 'express';
import morgan from 'morgan';
import cors from 'cors';

//FIC: imports Middlewares
import { FAIL } from './middlewares/resp.handler.js'; 
import { monitoreo } from './middlewares/monitor.middleware.js';

//FIC: Config para variables de entorno
import config from './config/config.js';
import './config/database.config.js';

//FIC: imports Routes
import routeAPI from "./api/v1/routes/index.js";

//Swagger
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './api/v1/docs/swagger.js';

// Servicios en segundo plano
import * as RecomendacionesService from './api/v1/services/recomendaciones.service.js';

const app = express();

//FIC: Settings
app.set('port', config.PORT);

//FIC: Middlewares generales
app.use(monitoreo);
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

//FIC: Routes
const api = config.API_URL;

// Fase 8 - Swagger UI
app.use(`${api}/api-docs`, swaggerUi.serveFiles(swaggerSpec), swaggerUi.setup(swaggerSpec));

// Ruta de bienvenida
app.get(`${api}`, (req,res)=>{
    res.send(
        `<h1>RESTful running in root</h1> <p> options_pwa: <b>${api}/api-docs</b> for more information.</p>`
    );
});

// Montamos las rutas
routeAPI(app);

// 404 en JSON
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
    status = 400;
    message = 'El cuerpo de la petición no es un JSON válido.';
  } else if (err.name === 'CastError' || err.name === 'ValidationError') {
    status = 400;
    message = err.message;
  } else if (err.status >= 400 && err.status < 500) {
    status = err.status;
    message = err.message;
  }

  if (status >= 500) console.error(err);
  res.status(status).json(FAIL(message));
});

// Iniciar precarga de recomendaciones
console.log('🔄 Cargando recomendaciones iniciales...');
RecomendacionesService.obtenerRecomendaciones()
    .then(() => console.log('✅ Recomendaciones cargadas en caché.'))
    .catch((err) => console.log('❌ Error al cargar recomendaciones:', err.message));

export default app;