// =====================================================================================================
// ARCHIVO: controllers/health.controller.js  →  CONTROLADOR DE SALUD DEL SERVICIO
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import mongoose from 'mongoose';
import config from '../../../config/config.js';
import { OK, FAIL } from '../../../middlewares/resp.handler.js';

// GET - salud del servicio.
// MongoDB: solo readyState 1 cuenta como "conectado"; cualquier otro estado es "desconectado" y responde 503.
// Supabase: no se consulta, solo se revisa que existan SUPABASE_URL y SUPABASE_KEY (no cambia el código).
// El 503 se responde con FAIL(mensaje, estado) para no perder el detalle de "servicios"
// (los errores de boom llegan al manejador de app.js sin data). Decisión aprobada por Ivan.
export const getHealth = async (req, res, next) => {
  try {
    const mongoConectado = mongoose.connection.readyState === 1;
    const supabaseConfigurado = Boolean(config.SUPABASE_URL && config.SUPABASE_KEY);
    const estado = {
      status: mongoConectado ? 'ok' : 'degradado',
      uptime: Math.round(process.uptime()), // segundos
      timestamp: new Date().toISOString(),
      servicios: {
        mongodb: mongoConectado ? 'conectado' : 'desconectado',
        supabase: supabaseConfigurado ? 'configurado' : 'sin configurar',
      },
    };
    if (mongoConectado) {
      return res.status(200).json(OK('Servicio en funcionamiento.', estado));
    }
    res.status(503).json(FAIL('Servicio degradado: MongoDB no está conectado.', estado));
  } catch (error) {
    next(error);
  }
};
