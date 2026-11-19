// =====================================================================================================
// ARCHIVO: controllers/auth.controller.js  →  CONTROLADOR DE LOGIN (TOKEN JWT)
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
import * as AuthService from '../services/auth.service.js';
import { obtenerContexto } from '../../../middlewares/contexto.middleware.js';

// POST /auth: recibe email y contraseña, el service los valida y regresa un token JWT que se manda en
// las demás peticiones como "Authorization: Bearer <token>".
export const login = async (req, res, next) => {
    try {
        const baseDatos = obtenerContexto().database ?? 'supabase';
        res.status(200).json(OK('Sesión iniciada.', await AuthService.login(req.body, baseDatos)));
    } catch (error) { next(error); }
};

// GET /auth/yo: quién soy según el token (sirve para probar que el token funciona)
// GET /auth/yo: regresa quién eres según el token (sirve para probar que el token funciona).
/* GET /auth/yo: quién soy según el token (sirve para probar que el token funciona)
export const yo = (req, res) => {
    const { sub, email, nombre, db, exp } = req.usuario;
    res.status(200).json(OK('Token válido.', { id: sub, email, nombre, base_datos: db, expira_en: new Date(exp * 1000).toISOString() }));
};*/
export const yo = (req, res) => {
    const { sub, email, nombre, db, exp } = req.usuario;

    const expiracionValida =
        Number.isFinite(exp) && exp > 0;

    res.status(200).json(
        OK('Token válido.', {
            id: sub,
            email,
            nombre,
            base_datos: db,
            expira_en: expiracionValida
                ? new Date(exp * 1000).toISOString()
                : null,
        })
    );
};
