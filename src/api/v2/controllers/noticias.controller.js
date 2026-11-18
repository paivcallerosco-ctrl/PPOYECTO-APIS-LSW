// =====================================================================================================
// ARCHIVO: controllers/noticias.controller.js  →  CONTROLADOR DE NOTICIAS
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================

import { OK } from '../../../middlewares/resp.handler.js';
import * as NoticiasService from '../services/noticias.service.js';

// GET /noticias?ticker=AAPL&horas=72
// Permite seleccionar el broker mediante x-broker o ?broker=
// GET /noticias?ticker=AAPL&horas=72: titulares de las últimas horas, clasificados por tono.
export const getNoticias = async (req, res, next) => {
    try {
        const broker = String(
            req.headers['x-broker'] ||
            req.query.broker ||
            'alpaca'
        ).trim().toLowerCase();

        const resultado = await NoticiasService.obtenerNoticias({
            ...req.query,
            broker,
        });

        res.status(200).json(
            OK('Noticias de la empresa.', resultado)
        );
    } catch (error) {
        next(error);
    }
};
