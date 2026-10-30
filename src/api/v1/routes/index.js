//FIC: Commerce Project
import { Router } from "express";
import config from "../../../config/config.js";
import recomendacionesRoutes from './recomendaciones.routes.js';
//FIC: Import Routes
import healthRoutes from './health.routes.js';
import monitorRoutes from './monitor.routes.js';
// MongoDB (Core)
import cadenaOpcionesRoutes from "./cadenaOpciones.routes.js"
import posicionRoutes from "./posicion.routes.js";

// Supabase y Quant (Core)
import estrategiaRoutes from './estrategia.routes.js';
import usuariosRoutes from './usuarios.routes.js';
import resultadosValuacionRoutes from './resultadosValuacion.routes.js';
import valuarRoutes from './valuar.routes.js';
import ivRoutes from './iv.routes.js';

// Motor Multi-pierna
import ratioSpreadRoutes from './ratioSpread.routes.js';
import pmccRoutes from './pmcc.routes.js'; 
import gammaScalpingRoutes from './gammaScalping.routes.js';
import metricsRoutes from './metrics.routes.js';
import payoffMatrixRoutes from './payoffMatrix.routes.js';
import legsRoutes from './legs.routes.js';

// Fase 4 — Alpaca y catálogos
import accountRoutes from './account.routes.js';
import ordersRoutes from './orders.routes.js';
import underlyingsRoutes from './underlyings.routes.js';
import etiquetasRoutes from './etiquetas.routes.js';

// Fase 5 — Sugerencia y preselección
import recommendSymbolRoutes from './recommendSymbol.routes.js';
import preseleccionRoutes from './preseleccion.routes.js';

// Fase 6 — Ejecución y coberturas
import coberturasRoutes from './coberturas.routes.js';

// Fase 7 — The Wheel
import wheelRoutes from './wheel.routes.js';

// Fase 8 — Documentación y Sistema
import systemRoutes from './system.routes.js';

const routerAPI = (app) => {
  const router = Router();
  const api = config.API_URL;
  app.use(api, router);

  // 1. Salud del servicio y Sistema
  router.use('/health', healthRoutes);
    router.use('/monitor', monitorRoutes);
  router.use('/sp', systemRoutes);

  // 2. Rutas Core (MongoDB y Supabase)
  router.use("/cadenas-opciones", cadenaOpcionesRoutes);
  router.use("/posiciones", posicionRoutes);
  
  // OJO: Las rutas de cada estrategia van ANTES de /estrategias
  router.use('/estrategias/wheel', wheelRoutes);
  router.use('/estrategias/ratio-spread', ratioSpreadRoutes);
  router.use('/estrategias/pmcc', pmccRoutes);    
  router.use('/estrategias/gamma-scalping', gammaScalpingRoutes);
  router.use('/estrategias', estrategiaRoutes);
  
  router.use('/usuarios', usuariosRoutes);
  router.use('/resultados-valuacion', resultadosValuacionRoutes);
  
  router.use('/quant/valuar', valuarRoutes);
  router.use('/quant/iv', ivRoutes);

  // 3. Motor Multi-pierna y métricas
  router.use('/metrics', metricsRoutes);
  router.use('/payoff-matrix', payoffMatrixRoutes);
  router.use('/legs', legsRoutes);

  // 4. Fase 4 — Alpaca (Cuenta, órdenes y catálogos)
  router.use('/account', accountRoutes);
  router.use('/orders', ordersRoutes);
  router.use('/underlyings', underlyingsRoutes);
  router.use('/etiquetas', etiquetasRoutes);

  // 5. Fase 5 — Sugerencias
  router.use('/recommend-option-symbol', recommendSymbolRoutes);
  router.use('/analisis/preseleccion', preseleccionRoutes);
  // Recomendaciones automáticas (solo Wheel)
  router.use('/recomendaciones', recomendacionesRoutes);
  // 6. Fase 6 — Coberturas
  router.use('/', coberturasRoutes); 

  // Return Router
  return router;
};
export default routerAPI;