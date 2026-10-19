//FIC: Commerce Project
import { Router } from "express";
import config from "../../../config/config.js";

//FIC: Import Routes
import healthRoutes from './health.routes.js';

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


import systemRoutes from './system.routes.js';

// NUEVO: Importamos las rutas de Gamma Scalping
import gammaScalpingRoutes from './gammaScalping.routes.js';


const routerAPI = (app) => {
  const router = Router();
  const api = config.API_URL;
  app.use(api, router);


  // 1. Salud del servicio y Sistema
  router.use('/health', healthRoutes);
  router.use('/sp', systemRoutes);

  // 1. Salud del servicio
  router.use('/health', healthRoutes);

  // 2. Rutas Core (MongoDB y Supabase)
  router.use("/cadenas-opciones", cadenaOpcionesRoutes);
  router.use("/posiciones", posicionRoutes);
  

  // OJO: Las rutas de cada estrategia van ANTES de /estrategias
  router.use('/estrategias/wheel', wheelRoutes);
=======
  // NUEVO: Montamos Gamma Scalping ANTES de /estrategias (igual que el ratio-spread)
  router.use('/estrategias/gamma-scalping', gammaScalpingRoutes);
  
  // Las rutas de estrategias van ANTES de /estrategias (si no, Express toma el nombre como un :id)

  router.use('/estrategias/ratio-spread', ratioSpreadRoutes);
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

  // 6. Fase 6 — Coberturas (Monta /protective-put y /collar-spread en la raíz)
  router.use('/', coberturasRoutes); 

  // 7. Fase 8 — Sistema y Docs
  router.use('/sp', systemRoutes);

  // Return Router
  return router;
};
export default routerAPI;