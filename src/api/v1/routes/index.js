//FIC: Commerce Project
import { Router } from "express";
import config from "../../../config/config.js";
//FIC: Import Routes
import cadenaOpcionesRoutes from "./cadenaOpciones.routes.js"
import posicionRoutes from "./posicion.routes.js";
import estrategiaRoutes from './estrategia.routes.js';
import usuariosRoutes from './usuarios.routes.js';
import resultadosValuacionRoutes from './resultadosValuacion.routes.js';
import valuarRoutes from './valuar.routes.js';
import ivRoutes from './iv.routes.js';
import healthRoutes from './health.routes.js';
import pmccRoutes from './pmcc.routes.js';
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
import systemRoutes from './system.routes.js';

const routerAPI = (app) => {
  const router = Router();
  const api = config.API_URL;
  app.use(api, router);
  //FIC: Routes
  // Salud del servicio [G]
  router.use('/health', healthRoutes);
  //MongoDB
  router.use("/cadenas-opciones", cadenaOpcionesRoutes);
  router.use("/posiciones", posicionRoutes);

  //Supabase
 // Las rutas de cada estrategia van ANTES de /estrategias (si no, Express toma el nombre como :id)
 router.use('/estrategias/pmcc', pmccRoutes);
 router.use('/estrategias/ratio-spread', ratioSpreadRoutes);
 router.use('/estrategias', estrategiaRoutes);
 router.use('/usuarios', usuariosRoutes);
 router.use('/resultados-valuacion', resultadosValuacionRoutes);
//
 router.use('/quant/valuar', valuarRoutes);
 router.use('/quant/iv', ivRoutes);

  // Métricas y matriz de P/L de posiciones multi-pierna [G]
  router.use('/metrics', metricsRoutes);
  router.use('/payoff-matrix', payoffMatrixRoutes);

  // Patas embebidas de una posición (CRUD con recálculo) [G]
  router.use('/legs', legsRoutes);
  // Fase 5 — Sugerencia, recomendación y preselección
  router.use('/recommend-option-symbol', recommendSymbolRoutes);
  router.use('/analisis/preseleccion', preseleccionRoutes);
    // Fase 6 — Coberturas
  router.use('/', coberturasRoutes); // monta /protective-put y /collar-spread
  
  // Fase 4 — Alpaca y catálogos
  router.use('/account', accountRoutes);
  router.use('/orders', ordersRoutes);
  router.use('/underlyings', underlyingsRoutes);
  router.use('/etiquetas', etiquetasRoutes);

    // Fase 8 — Documentación y Sistema
  router.use('/sp', systemRoutes);

  // Fase 6 — Coberturas
  router.use('/', coberturasRoutes); 

  // Return Router
  return router;
};
export default routerAPI;