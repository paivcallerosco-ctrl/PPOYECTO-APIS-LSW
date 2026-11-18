// =====================================================================================================
// ARCHIVO: controllers/wheel.controller.js  →  CONTROLADOR DE THE WHEEL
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
import * as WheelService from '../services/wheel.service.js';

// POST /analizar: prima, rendimiento anualizado y riesgo del put, sin guardar.
export const analizar = (req, res, next) => {
    try { res.status(200).json(OK('Análisis de The Wheel calculado.', WheelService.analizar(req.body))); }
    catch (error) { next(error); }
};

// POST: guarda la posición en BORRADOR.
export const crear = async (req, res, next) => {
    try { res.status(201).json(OK('Posición creada.', await WheelService.crear(req.body))); }
    catch (error) { next(error); }
};

// GET: lista posiciones.
export const listar = async (req, res, next) => {
    try { res.status(200).json(OK('Posiciones obtenidas.', await WheelService.listar(req.query))); }
    catch (error) { next(error); }
};

// POST /:id/avanzar: mueve el ciclo (asignación → acciones → covered call, o expiración).
export const avanzar = async (req, res, next) => {
    try { res.status(200).json(OK('Ciclo avanzado.', await WheelService.avanzar(req.params.id, req.body))); }
    catch (error) { next(error); }
};

// GET /ciclo/:id/resumen: primas cobradas, costo base y P/L del ciclo.
export const resumen = async (req, res, next) => {
    try { res.status(200).json(OK('Resumen del ciclo.', await WheelService.resumenCiclo(req.params.ciclo_id))); }
    catch (error) { next(error); }
};

// POST /:id/ejecutar: manda la orden al broker.
export const ejecutar = async (req, res, next) => {
    try {
        // body opcional: { precio_limite: número | "BID" | "MID" }
        const resultado = await WheelService.ejecutar(req.params.id, req.body ?? {});
        res.status(200).json(OK('Orden enviada al broker.', resultado));
    }
    catch (error) { next(error); }
};

// GET /:id/seguimiento: cómo va con el precio de hoy.
export const seguimiento = async (req, res, next) => {
    try {
        const resultado = await WheelService.seguimiento(req.params.id);
        res.status(200).json(OK('Seguimiento de la orden.', resultado));
    } catch (error) { next(error); }
};

// GET /ciclo/:id/estado: compara lo guardado contra lo que dice el broker.
export const estadoEnVivo = async (req, res, next) => {
    try {
        const resultado = await WheelService.estadoEnVivo(req.params.ciclo_id);
        res.status(200).json(OK('Estado en vivo calculado.', resultado));
    } catch (error) {
        next(error);
    }
};

// GET /:id: una posición.
export const obtener = async (req, res, next) => {
    try { res.status(200).json(OK('Posición obtenida.', await WheelService.obtener(req.params.id))); }
    catch (error) { next(error); }
};

// DELETE /:id: borra una posición.
export const eliminar = async (req, res, next) => {
    try { res.status(200).json(OK('Posición eliminada.', await WheelService.eliminar(req.params.id))); }
    catch (error) { next(error); }
};

// DELETE /ciclo/:id: borra todo el ciclo.
export const eliminarCiclo = async (req, res, next) => {
    try { res.status(200).json(OK('Ciclo eliminado.', await WheelService.eliminarCiclo(req.params.ciclo_id))); }
    catch (error) { next(error); }
};

// POST /:id/cerrar: recompra la opción antes de vencer.
export const cerrar = async (req, res, next) => {
    try { res.status(200).json(OK('Cierre de la opción.', await WheelService.cerrar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

// POST /:id/rolar: recompra y vende otra más adelante.
export const rolar = async (req, res, next) => {
    try { res.status(200).json(OK('Rol de la opción.', await WheelService.rolar(req.params.id, req.body ?? {}))); }
    catch (error) { next(error); }
};

// GET = vista previa (no cambia nada); POST = aplica /avanzar a lo que encuentre
// detectar: busca asignaciones y expiraciones en el broker.
export const detectar = async (req, res, next) => {
    try {
        const aplicar = req.method === 'POST';
        const resultado = await WheelService.detectarEventos({ aplicar });
        res.status(200).json(OK(aplicar ? 'Eventos de Alpaca aplicados.' : 'Eventos de Alpaca (vista previa).', resultado));
    } catch (error) { next(error); }
};

// POST /sincronizar: compara Mongo con el broker y dice qué sobra o falta.
export const sincronizar = async (req, res, next) => {
    try { res.status(200).json(OK('Comparación con Alpaca.', await WheelService.sincronizar())); }
    catch (error) { next(error); }
};