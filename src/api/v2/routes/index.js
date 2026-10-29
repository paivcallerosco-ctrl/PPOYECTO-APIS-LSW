// API v2: lo nuevo del PMCC (recomendaciones sin parámetros, delta mínima de 0.80 en el LEAPS
// y fechas opcionales en optimizar). La v1 se queda como estaba; aquí cada estrategia puede
// agregar su versión nueva sin tocar la v1.
import { Router } from 'express';

import pmccRoutes from './pmcc.routes.js';
import recomendacionesRoutes from './recomendaciones.routes.js';

export const API_URL_V2 = '/api/v2';

const routerAPIv2 = (app) => {
    const router = Router();

    app.use(API_URL_V2, router);

    router.use('/estrategias/pmcc', pmccRoutes);
    router.use('/recomendaciones', recomendacionesRoutes);

    return router;
};

export default routerAPIv2;
