// ====================================================================================================
// ARCHIVO: routes/index.js  →  "TABLERO DE CONEXIONES" DE LA API v2
// QUÉ HACE: junta TODOS los archivos de rutas y le dice a Express en qué dirección vive cada uno.
//   router.use('/noticias', noticiasRoutes) = "todo lo que empiece con /api/v2/noticias, pásalo a noticias.routes.js".
// POR QUÉ: así cada tema vive en su archivo y aquí solo se ve el mapa completo.
// EL ORDEN IMPORTA: los middlewares (contexto, protegerEscrituras) solo afectan a las rutas montadas DESPUÉS de ellos.
// ====================================================================================================
import { Router } from "express";
// swagger-ui-express dibuja la página de documentación; swaggerSpecV2 es el contenido (sale de los bloques @openapi).
import swaggerUi from 'swagger-ui-express';
import { swaggerSpecV2 } from '../docs/swagger.js';

// Un import por cada archivo de rutas (cada uno exporta su router).
import healthRoutes from './health.routes.js';
import cadenaOpcionesRoutes from "./cadenaOpciones.routes.js";
import posicionRoutes from "./posicion.routes.js";
import backspreadRoutes from './backspread.routes.js';
import estrategiaRoutes from './estrategia.routes.js';
import usuariosRoutes from './usuarios.routes.js';
import resultadosValuacionRoutes from './resultadosValuacion.routes.js';
import valuarRoutes from './valuar.routes.js';
import ivRoutes from './iv.routes.js';
import ratioSpreadRoutes from './ratioSpread.routes.js';
import metricsRoutes from './metrics.routes.js';
import payoffMatrixRoutes from './payoffMatrix.routes.js';
import legsRoutes from './legs.routes.js';
import accountRoutes from './account.routes.js';
import ordersRoutes from './orders.routes.js';
import underlyingsRoutes from './underlyings.routes.js';
import etiquetasRoutes from './etiquetas.routes.js';
import recommendSymbolRoutes from './recommendSymbol.routes.js';
import preseleccionRoutes from './preseleccion.routes.js';
import coberturasRoutes from './coberturas.routes.js';
import wheelRoutes from './wheel.routes.js';
import pmccRoutes from './pmcc.routes.js';
import gammaScalpingRoutes from './gammaScalping.routes.js';
import systemRoutes from './system.routes.js';
import monitorRoutes from './monitor.routes.js';
import recomendacionesRoutes from './recomendaciones.routes.js';
import noticiasRoutes from './noticias.routes.js';
import mercadoRoutes from './mercado.routes.js';
import indicadoresRoutes from './indicadores.routes.js';
import contratosHistoricosRoutes from './contratosHistoricos.routes.js';
import empresasRoutes from './empresas.routes.js';
import authRoutes from './auth.routes.js';
import { calendarioRouter, opcionesRouter, financieroRouter, volatilidadRouter } from './datosEmpresa.routes.js';
// contexto: lee las cabeceras x-broker (alpaca/webull/ibkr), x-mode (online/offline) y x-database (supabase/mongo).
import { contexto } from '../../../middlewares/contexto.middleware.js';
// protegerEscrituras: deja pasar libres los GET; POST/PUT/DELETE piden token JWT (salvo excepciones como /auth).
import { protegerEscrituras } from '../../../middlewares/auth.middleware.js';
import brokersEstadoRoutes from './brokersEstado.routes.js';
import registroRoutes from './registro.routes.js';

// API versión 2 (/api/v2): aquí vive TODO lo actual (estrategias, datos en vivo, brokers, usuarios...).
// /api/v1 quedó como la versión anterior: solo bienvenida, health y auth.
// Todo el código actual (routes, controllers, services, models, quant, utils) vive en src/api/v2.
export const API_V2 = '/api/v2';

// Función que recibe la app de Express (desde app.js) y le cuelga todas las rutas de v2.
const routerAPIv2 = (app) => {
  const router = Router();
  const api = API_V2;

  // Swagger de v2 y bienvenida
  // /api/v2/api-docs → página de Swagger.
  app.use(`${api}/api-docs`, swaggerUi.serveFiles(swaggerSpecV2), swaggerUi.setup(swaggerSpecV2));
  // /api/v2 sola → página de bienvenida en HTML.
  app.get(api, (req, res) => {
    res.send(`<h1>RESTful v2 running</h1> <p> options_pwa: <b>${api}/api-docs</b> for more information.</p>`);
  });

  // A partir de aquí todo lo que se cuelgue en "router" queda debajo de /api/v2.
  app.use(api, router);
  // Fase 7: cabeceras x-broker / x-mode / x-database y token para las rutas que mandan órdenes o cambian datos
  router.use(contexto);
  // /registro va ANTES de protegerEscrituras a propósito: registrarse no puede pedir token.
  router.use('/registro', registroRoutes); // registro público (sin token), x-database elige la base
  // Desde esta línea, todo POST/PUT/DELETE necesita token.
  router.use(protegerEscrituras);
  router.use('/auth', authRoutes);

  // Sistema
  router.use('/health', healthRoutes);
  router.use('/sp', systemRoutes);
  router.use('/monitor', monitorRoutes);

  // Core
  router.use("/cadenas-opciones", cadenaOpcionesRoutes);
  router.use("/posiciones", posicionRoutes);
   router.use('/backspread', backspreadRoutes);
  
  // Estrategias
  // Las rutas específicas (/estrategias/wheel...) van antes que la general /estrategias para que no se las "coma".
  router.use('/estrategias/wheel', wheelRoutes);
  router.use('/estrategias/pmcc', pmccRoutes);
  router.use('/estrategias/ratio-spread', ratioSpreadRoutes);
  router.use('/estrategias/backspread', backspreadRoutes);
  router.use('/estrategias/gamma-scalping', gammaScalpingRoutes);
  router.use('/estrategias', estrategiaRoutes);
 
  
  
  router.use('/usuarios', usuariosRoutes);
  router.use('/resultados-valuacion', resultadosValuacionRoutes);
  router.use('/quant/valuar', valuarRoutes);
  router.use('/quant/iv', ivRoutes);
  router.use('/metrics', metricsRoutes);
  router.use('/payoff-matrix', payoffMatrixRoutes);
  router.use('/legs', legsRoutes);
  
  // Alpaca
  router.use('/account', accountRoutes);
  router.use('/orders', ordersRoutes);
  router.use('/underlyings', underlyingsRoutes);
  router.use('/etiquetas', etiquetasRoutes);
  
  // Fase 5 y 6
  router.use('/recommend-option-symbol', recommendSymbolRoutes);
  router.use('/analisis/preseleccion', preseleccionRoutes);
  // Coberturas se monta en la raíz porque sus rutas ya traen su nombre completo (/protective-put, /collar-spread, /coberturas).
  router.use('/', coberturasRoutes);

  router.use('/recomendaciones', recomendacionesRoutes);
  router.use('/brokers', brokersEstadoRoutes); // combo de broker de la PWA
  router.use('/noticias', noticiasRoutes);
  router.use('/indicadores', indicadoresRoutes);
  router.use('/contratos-historicos', contratosHistoricosRoutes);
  router.use('/mercado', mercadoRoutes);
  router.use('/empresas', empresasRoutes); // nombre de una empresa (encabezado del Screener)

  // Datos de empresa del screener (calendario, actividad de opciones, financiero SEC, volatilidad e IV Rank)
  router.use('/calendario', calendarioRouter);
  router.use('/opciones', opcionesRouter);
  router.use('/financiero', financieroRouter);
  router.use('/volatilidad', volatilidadRouter);

  return router;
};
export default routerAPIv2;