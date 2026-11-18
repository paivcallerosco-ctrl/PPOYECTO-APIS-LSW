// =====================================================================================================
// ARCHIVO: controllers/registro.controller.js  →  CONTROLADOR DE REGISTRO DE USUARIOS
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import { registrar } from '../services/registro.service.js';

// Base de datos: cabecera x-database (supabase por defecto | mongo)
// POST /registro: crea la cuenta (Supabase o Mongo según x-database) y responde 201.
export const postRegistro = async (req, res, next) => {
    try {
        const baseDatos = String(req.headers['x-database'] ?? 'supabase').trim().toLowerCase() === 'mongo' ? 'mongo' : 'supabase';
        const r = await registrar(req.body, baseDatos);
        res.status(201).json({ message: `Cuenta creada en ${baseDatos === 'mongo' ? 'MongoDB' : 'Supabase'}.`, data: r, success: true, fail: false });
    } catch (error) { next(error); }
};
