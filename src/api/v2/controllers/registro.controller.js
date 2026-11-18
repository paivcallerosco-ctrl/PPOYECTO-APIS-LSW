import { registrar } from '../services/registro.service.js';

// Base de datos: cabecera x-database (supabase por defecto | mongo)
export const postRegistro = async (req, res, next) => {
    try {
        const baseDatos = String(req.headers['x-database'] ?? 'supabase').trim().toLowerCase() === 'mongo' ? 'mongo' : 'supabase';
        const r = await registrar(req.body, baseDatos);
        res.status(201).json({ message: `Cuenta creada en ${baseDatos === 'mongo' ? 'MongoDB' : 'Supabase'}.`, data: r, success: true, fail: false });
    } catch (error) { next(error); }
};
