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

const app = express();

//FIC: Settings
app.set('port', config.PORT);
app.disable('x-powered-by'); // Ocultamos Express por seguridad

//FIC: Middlewares generales
app.use(monitoreo);
app.use(cors());

// Rate Limiting Básico (Límite de peticiones para evitar ataques)
const peticionesPorIP = new Map();
app.use((req, res, next) => {
    const ip = req.ip;
    const ahora = Date.now();
    const ventana = 60000; // 1 minuto
    const limite = 150; // Aumentamos a 150 para que no estorbe en tus pruebas

    if (!peticionesPorIP.has(ip)) peticionesPorIP.set(ip, []);
    const tiempos = peticionesPorIP.get(ip).filter(t => ahora - t < ventana);
    tiempos.push(ahora);
    peticionesPorIP.set(ip, tiempos);

    if (tiempos.length > limite) {
        return res.status(429).json(FAIL('Demasiadas peticiones. Intenta de nuevo en un minuto.'));
    }
    next();
});

app.use(morgan('dev'));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));

//FIC: Routes
const api = config.API_URL;

// Swagger UI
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

export default app;