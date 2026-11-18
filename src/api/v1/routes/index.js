import { Router } from "express";
import config from "../../../config/config.js";

import healthRoutes from '../../v2/routes/health.routes.js';
import authRoutes from '../../v2/routes/auth.routes.js';
import { contexto } from '../../../middlewares/contexto.middleware.js';
import { FAIL } from '../../../middlewares/resp.handler.js';

// /api/v1 es la VERSIÓN ANTERIOR (de adorno): solo queda la bienvenida (app.js), /health y /auth, y hasta esas dos
// usan el código de v2. Los demás archivos de src/api/v1 son la versión vieja: ya NO se ejecutan.
// Todo lo actual (estrategias, datos en vivo, brokers, usuarios, catálogos...) está en /api/v2
// (ver src/api/v2/routes/index.js). Una ruta que ya no está aquí responde 404 con un aviso para usar /api/v2.
const routerAPI = (app) => {
  const router = Router();
  const api = config.API_URL;
  app.use(api, router);
  router.use(contexto);

  router.use('/health', healthRoutes);
  router.use('/auth', authRoutes);

  // Lo demás se movió a v2: 404 en JSON que dice a dónde ir
  router.use((req, res) => {
    res.status(404).json(FAIL(`Ruta no encontrada en /api/v1: ${req.method} ${req.originalUrl}. Ahora está en /api/v2${req.path}`));
  });

  return router;
};
export default routerAPI;