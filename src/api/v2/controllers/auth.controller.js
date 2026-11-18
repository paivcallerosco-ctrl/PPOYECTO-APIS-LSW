import { OK } from '../../../middlewares/resp.handler.js';
import * as AuthService from '../services/auth.service.js';
import { obtenerContexto } from '../../../middlewares/contexto.middleware.js';

export const login = async (req, res, next) => {
    try {
        const baseDatos = obtenerContexto().database ?? 'supabase';
        res.status(200).json(OK('Sesión iniciada.', await AuthService.login(req.body, baseDatos)));
    } catch (error) { next(error); }
};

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
