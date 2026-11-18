import { Router } from "express";
import swaggerUi from 'swagger-ui-express';
import { swaggerSpecV2 } from '../docs/swagger.js';

import healthRoutes from './health.routes.js';
import cadenaOpcionesRoutes from "./cadenaOpciones.routes.js";
import posicionRoutes from "./posicion.routes.js";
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
import { contexto } from '../../../middlewares/contexto.middleware.js';
import { protegerEscrituras } from '../../../middlewares/auth.middleware.js';
import brokersEstadoRoutes from './brokersEstado.routes.js';
import registroRoutes from './registro.routes.js';

// API versión 2 (/api/v2): aquí vive TODO lo actual (estrategias, datos en vivo, brokers, usuarios...).
// /api/v1 quedó como la versión anterior: solo bienvenida, health y auth.
// Todo el código actual (routes, controllers, services, models, quant, utils) vive en src/api/v2.
export const API_V2 = '/api/v2';

const routerAPIv2 = (app) => {
  const router = Router();
  const api = API_V2;

  // Swagger de v2 y bienvenida
  app.use(`${api}/api-docs`, swaggerUi.serveFiles(swaggerSpecV2), swaggerUi.setup(swaggerSpecV2));
  app.get(api, (req, res) => {
    res.send(`<h1>RESTful v2 running</h1> <p> options_pwa: <b>${api}/api-docs</b> for more information.</p>`);
  });

  app.use(api, router);
  // Fase 7: cabeceras x-broker / x-mode / x-database y token para las rutas que mandan órdenes o cambian datos
  router.use(contexto);
  router.use('/registro', registroRoutes); // registro público (sin token), x-database elige la base
  router.use(protegerEscrituras);
  router.use('/auth', authRoutes);

  // Sistema
  router.use('/health', healthRoutes);
  router.use('/sp', systemRoutes);
  router.use('/monitor', monitorRoutes);

  // Core
  router.use("/cadenas-opciones", cadenaOpcionesRoutes);
  router.use("/posiciones", posicionRoutes);
  
  // Estrategias
  router.use('/estrategias/wheel', wheelRoutes);
  router.use('/estrategias/pmcc', pmccRoutes);
  router.use('/estrategias/ratio-spread', ratioSpreadRoutes);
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