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
 router.use('/estrategias', estrategiaRoutes);
 router.use('/usuarios', usuariosRoutes);
 router.use('/resultados-valuacion', resultadosValuacionRoutes);
//
 router.use('/quant/valuar', valuarRoutes);
 router.use('/quant/iv', ivRoutes);

  // Return Router
  return router;
};
export default routerAPI;
