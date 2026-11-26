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
import routeAPIv2 from "./api/v2/routes/index.js"; // v2: todo lo actual. v1 queda solo con health y auth

//Swagger
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './api/v1/docs/swagger.js';

const app = express();
const enProduccion = config.NODE_ENV === 'production';

//FIC: Settings
app.set('port', config.PORT);
app.disable('x-powered-by'); // Ocultamos Express por seguridad
// Detrás de un proxy (Render) req.ip sería la IP del proxy para todos: con TRUST_PROXY=1 se lee la IP real
app.set('trust proxy', config.TRUST_PROXY);

//FIC: Middlewares generales
app.use(monitoreo);

// CORS: solo los orígenes de CORS_ORIGENES. Sin la variable: todos en desarrollo, ninguno en producción.
const origenesPermitidos = config.CORS_ORIGENES;
app.use(cors({
    origin: (origen, listo) => {
        if (!origen) return listo(null, true); // Postman, curl, .http y peticiones del mismo servidor
        if (origenesPermitidos.length === 0) return listo(null, !enProduccion);
        return listo(null, origenesPermitidos.includes(origen));
    },
}));

// Rate Limiting Básico (Límite de peticiones para evitar ataques)
// Dos cupos por IP y por minuto [Equipo]:
//   - LECTURAS (GET/HEAD/OPTIONS): 1200. Con solo abrir Mercado la PWA pide ~150 en un minuto (cadenas, velas,
//     volatilidad, noticias, calendario, financiero y recomendaciones de cada empresa recomendada); con el límite anterior
//     de 150 el servidor se bloqueaba solo y las recomendaciones salían vacías. Las lecturas ya están protegidas por el
//     limitador de Alpaca (services/brokers/alpacaLimitador.js) y por la memoria de cada servicio.
//   - ESCRITURAS (POST/PUT/PATCH/DELETE: login, registro, órdenes): 150, como antes (protege contra fuerza bruta y
//     contra mandar órdenes de más).
const VENTANA_MS = 60000; // 1 minuto
const LIMITE_LECTURAS = 1200;
const LIMITE_ESCRITURAS = 150;
const LECTURAS = new Set(['GET', 'HEAD', 'OPTIONS']);
const peticionesPorIP = new Map(); // "ip|L" o "ip|E" → tiempos
// Limpieza periódica: sin esto el Map crece con cada IP nueva y nunca libera memoria
setInterval(() => {
    const ahora = Date.now();
    for (const [ip, tiempos] of peticionesPorIP) {
        if (!tiempos.length || ahora - tiempos[tiempos.length - 1] >= VENTANA_MS) peticionesPorIP.delete(ip);
    }
}, VENTANA_MS).unref();

app.use((req, res, next) => {
    const lectura = LECTURAS.has(req.method);
    const clave = `${req.ip}|${lectura ? 'L' : 'E'}`;
    const limite = lectura ? LIMITE_LECTURAS : LIMITE_ESCRITURAS;
    const ahora = Date.now();

    const tiempos = (peticionesPorIP.get(clave) || []).filter((t) => ahora - t < VENTANA_MS);
    tiempos.push(ahora);
    peticionesPorIP.set(clave, tiempos);

    if (tiempos.length > limite) {
        res.set('Retry-After', '60');
        return res.status(429).json(FAIL('Demasiadas peticiones. Intenta de nuevo en un minuto.'));
    }
    next();
});

app.use(morgan(enProduccion ? 'combined' : 'dev'));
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

// Montamos las rutas: v1 (anterior: health y auth) y v2 (todo lo actual)
routeAPI(app);
routeAPIv2(app);

// 404 en JSON
app.use((req, res) => {
  res.status(404).json(FAIL(`Ruta no encontrada: ${req.method} ${req.originalUrl}`));
});

// Middleware para el manejo de errores
app.use((err, req, res, next) => {
  let status = 500;
  let message = 'Error interno del servidor.';

  // MongoDB caído (sin internet o sin DNS): 503 con el motivo, en vez de un 500 genérico que la PWA reintenta
  const mongoCaido = /^Mongo(ose)?(ServerSelection|Network)Error$/.test(err.name || '')
    || /buffering timed out|before initial connection/i.test(err.message || '');
  if (mongoCaido) {
    status = 503;
    message = 'La base de datos (MongoDB) no está conectada. Revisa tu internet o el DNS; la API se vuelve a conectar sola.';
  } else if (err.isBoom) {
    status = err.output.statusCode;
    message = err.output.payload.message;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'El cuerpo de la petición no es un JSON válido.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'El cuerpo de la petición es demasiado grande (máximo 10 KB).';
  } else if (err.name === 'CastError' || err.name === 'ValidationError') {
    status = 400;
    message = err.message;
  } else if (err.status >= 400 && err.status < 500) {
    status = err.status;
    message = err.message;
  }

  if (status >= 500) console.error(`[${req.id}]`, err);
  res.status(status).json(FAIL(message));
});

export default app;