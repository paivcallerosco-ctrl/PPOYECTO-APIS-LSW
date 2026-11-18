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
