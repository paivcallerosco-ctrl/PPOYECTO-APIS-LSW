
import * as backspreadService from '../services/backspread.service.js';

// ANALIZAR
export const analizar = (req, res, next) => {
    try {
        const resultado = backspreadService.analizar(req.body);

        res.status(200).json({
            success: true,
            data: resultado,
        });
    } catch (error) {
        next(error);
    }
};

// CREATE
export const crear = async (req, res, next) => {
    try {
        const backspread = await backspreadService.crear(req.body);

        res.status(201).json({
            success: true,
            data: backspread,
        });
    } catch (error) {
        next(error);
    }
};

// READ - LIST
export const listar = async (req, res, next) => {
    try {
        const resultado = await backspreadService.listar(req.query);

        res.status(200).json({
            success: true,
            data: resultado,
        });
    } catch (error) {
        next(error);
    }
};

// READ - ONE
export const obtener = async (req, res, next) => {
    try {
        const backspread = await backspreadService.obtener(req.params.id);

        res.status(200).json({
            success: true,
            data: backspread,
        });
    } catch (error) {
        next(error);
    }
};

// UPDATE
export const actualizar = async (req, res, next) => {
    try {
        const backspread = await backspreadService.actualizar(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            data: backspread,
        });
    } catch (error) {
        next(error);
    }
};

// DELETE
export const eliminar = async (req, res, next) => {
    try {
        const resultado = await backspreadService.eliminar(req.params.id);

        res.status(200).json({
            success: true,
            data: resultado,
        });
    } catch (error) {
        next(error);
    }
};
