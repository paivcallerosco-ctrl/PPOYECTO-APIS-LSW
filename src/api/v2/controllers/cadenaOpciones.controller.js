// =====================================================================================================
// ARCHIVO: controllers/cadenaOpciones.controller.js  →  CONTROLADOR DE CRUD DE CADENAS DE OPCIONES GUARDADAS (Mongo)
// QUÉ HACE UN CONTROLADOR: recibe la petición HTTP (req), le pasa los datos al service que hace el trabajo y responde (res).
//   req.query  = lo que viene en la URL después del "?" (ej. ?ticker=AAPL)
//   req.params = partes variables de la ruta (ej. /:id)
//   req.body   = el JSON que se manda en POST o PUT
//   res.status(200).json(OK(mensaje, datos)) = responde 200 con la forma estándar { success, message, data }
//   next(error) = si algo falla, el error se va al manejador central (app.js), que responde 400, 404, 500... con su mensaje.
// POR QUÉ SEPARADO: el controlador solo "atiende la ventanilla"; las cuentas viven en los services
//   (así se pueden probar sin levantar el servidor).
// =====================================================================================================
import * as CadenaOpcionesServices from '../services/cadenaOpciones.service.js';
import boom from '@hapi/boom';
import { OK } from '../../../middlewares/resp.handler.js'; // ajusta la ruta

//GET - todas las cadenas
// GET /cadenas-opciones: todas las cadenas guardadas.
export const getCadenasList = async (req, res, next) => {
  try {
    const cadenasList = await CadenaOpcionesServices.getCadenasList();
    res.status(200).json(OK('Cadenas de opciones obtenidas.', cadenasList));
  } catch (error) {
    next(error);
  }
};

//GET - una cadena por id
// GET /cadenas-opciones/:id: una cadena; si no existe → 404.
export const getCadenaItem = async (req, res, next) => {
  try {
    const cadenaItem = await CadenaOpcionesServices.getCadenaItem(req.params.id);
    if (!cadenaItem) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones obtenida.', cadenaItem));
  } catch (error) {
    next(error);
  }
};

//POST - crear cadena
// POST /cadenas-opciones: guarda una cadena nueva (responde 201 = creado).
export const createCadena = async (req, res, next) => {
  try {
    const nuevaCadena = await CadenaOpcionesServices.createCadena(req.body);
    res.status(201).json(OK('Cadena de opciones creada.', nuevaCadena));
  } catch (error) {
    next(error);
  }
};

//PUT - reemplazar cadena (con los validadores del esquema)
// PUT /cadenas-opciones/:id: reemplaza la cadena revisando las reglas del modelo.
export const updateCadena = async (req, res, next) => {
  try {
    const cadena = await CadenaOpcionesServices.updateCadena(req.params.id, req.body);
    if (!cadena) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones actualizada.', cadena));
  } catch (error) {
    next(error);
  }
};

//DELETE - eliminar cadena
// DELETE /cadenas-opciones/:id: borra la cadena.
export const deleteCadena = async (req, res, next) => {
  try {
    const cadena = await CadenaOpcionesServices.deleteCadena(req.params.id);
    if (!cadena) {
      throw boom.notFound('No se encontró la cadena de opciones requerida.');
    }
    res.status(200).json(OK('Cadena de opciones eliminada.', cadena));
  } catch (error) {
    next(error);
  }
};
