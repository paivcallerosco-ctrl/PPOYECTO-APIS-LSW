"use strict";

var _interopRequireDefault = require("@babel/runtime/helpers/interopRequireDefault");
Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.resumenCiclo = exports.listar = exports.estadoEnVivo = exports.ejecutar = exports.crear = exports.avanzar = exports.analizar = void 0;
var _boom = _interopRequireDefault(require("@hapi/boom"));
var _mongoose = _interopRequireDefault(require("mongoose"));
var _Posicion = _interopRequireDefault(require("../models/Posicion.js"));
var _valuar = require("../quant/valuar.js");
var _referenciasService = require("./referencias.service.js");
var _index = require("./brokers/index.js");
var _occ = require("../utils/occ.js");
const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
const calcularT = fecha => {
  const d = new Date(fecha);
  if (isNaN(d)) return null;
  return (d.getTime() - Date.now()) / MS_POR_ANIO;
};

// 1. ANÁLISIS (Con validaciones estrictas)
const analizar = (body = {}) => {
  const {
    ticker,
    tipo_operacion,
    strike,
    fecha_vencimiento,
    prima_cobrada,
    contratos,
    precio_subyacente,
    volatilidad
  } = body;
  if (!['CASH_SECURED_PUT', 'COVERED_CALL'].includes(tipo_operacion)) throw _boom.default.badRequest('tipo_operacion inválido.');
  const T = calcularT(fecha_vencimiento);
  if (!(T > 0)) throw _boom.default.badRequest('El vencimiento debe ser futuro.');
  const S = Number(precio_subyacente);
  if (!(S > 0)) throw _boom.default.badRequest('precio_subyacente es obligatorio y debe ser mayor a 0.');
  const K = Number(strike);
  if (!(K > 0)) throw _boom.default.badRequest('strike debe ser mayor a 0.');
  const prima = Number(prima_cobrada);
  if (!(prima >= 0)) throw _boom.default.badRequest('prima_cobrada no puede ser negativa.');
  const cant = contratos === undefined || contratos === null ? 1 : Number(contratos);
  if (!Number.isInteger(cant) || cant < 1) {
    throw _boom.default.badRequest('contratos debe ser un entero mayor o igual a 1.');
  }
  const sigma = Number(volatilidad) || 0.30;
  const tipoOpcion = tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
  const g = (0, _valuar.griegas)(tipoOpcion, S, K, T, 0.05, sigma, 0);
  let capital_asegurado = tipo_operacion === 'CASH_SECURED_PUT' ? K * 100 * cant : S * 100 * cant;
  let rendimientoPeriodo = prima * 100 * cant / capital_asegurado;
  let rendimiento_anualizado = rendimientoPeriodo * (365 / (T * 365));
  const punto_equilibrio = tipo_operacion === 'CASH_SECURED_PUT' ? K - prima : S - prima;
  return {
    ticker,
    tipo_operacion,
    strike: K,
    fecha_vencimiento,
    precio_subyacente: S,
    T: Number(T.toFixed(6)),
    analisis: {
      griegas: {
        delta: Number(g.delta.toFixed(4)),
        theta: Number(g.theta.toFixed(4))
      },
      capital_asegurado: Number(capital_asegurado.toFixed(2)),
      ingreso_prima_total: Number((prima * 100 * cant).toFixed(2)),
      rendimiento_anualizado: Number((rendimiento_anualizado * 100).toFixed(2)),
      probabilidad_asignacion: Number((Math.abs(g.delta) * 100).toFixed(2)),
      punto_equilibrio: Number(punto_equilibrio.toFixed(2))
    }
  };
};

// 2. CREAR
exports.analizar = analizar;
const crear = async (body = {}) => {
  const {
    ticker,
    tipo_operacion,
    strike,
    fecha_vencimiento,
    prima_cobrada,
    contratos,
    fecha_apertura,
    ciclo_id
  } = body;
  const finalCicloId = ciclo_id || new _mongoose.default.Types.ObjectId().toString();
  const K = Number(strike);
  const prima = Number(prima_cobrada);
  const cant = Number(contratos) || 1;
  const costo_base = tipo_operacion === 'CASH_SECURED_PUT' ? K - prima : null;
  const doc = new _Posicion.default({
    ticker,
    tipo_operacion,
    strike: K,
    fecha_vencimiento,
    prima_cobrada: prima,
    contratos: cant,
    fecha_apertura,
    estado: 'ABIERTA',
    ciclo_id: finalCicloId,
    costo_base_ajustado: costo_base,
    primas_totales: prima * 100 * cant
  });
  try {
    return await doc.save();
  } catch (error) {
    throw _boom.default.badRequest(error.message);
  }
};

// 3. AVANZAR
exports.crear = crear;
const avanzar = async (id, body = {}) => {
  (0, _referenciasService.validarObjectId)(id);
  const {
    accion
  } = body;
  const session = await _mongoose.default.startSession();
  session.startTransaction();
  try {
    const doc = await _Posicion.default.findById(id).session(session);
    if (!doc) throw _boom.default.notFound('Posición no encontrada.');
    if (doc.estado !== 'ABIERTA') throw _boom.default.badRequest('La posición ya está cerrada.');
    if (accion === 'EXPIRAR') {
      doc.estado = 'EXPIRADA';
      await doc.save({
        session
      });
      await session.commitTransaction();
      return {
        mensaje: 'Posición expirada. Prima asegurada.',
        posicion: doc
      };
    }
    if (accion === 'ASIGNAR' && doc.tipo_operacion === 'CASH_SECURED_PUT') {
      doc.estado = 'ASIGNADA';
      await doc.save({
        session
      });
      const acciones = new _Posicion.default({
        ticker: doc.ticker,
        tipo_operacion: 'ACCIONES',
        contratos: doc.contratos,
        precio_entrada: doc.costo_base_ajustado,
        fecha_apertura: new Date(),
        estado: 'ABIERTA',
        ciclo_id: doc.ciclo_id,
        primas_totales: doc.primas_totales
      });
      await acciones.save({
        session
      });
      await session.commitTransaction();
      return {
        mensaje: 'Put asignado. Acciones creadas con costo ajustado.',
        nueva_posicion: acciones
      };
    }
    if (accion === 'EJERCER' && doc.tipo_operacion === 'COVERED_CALL') {
      const acciones = await _Posicion.default.findOne({
        ciclo_id: doc.ciclo_id,
        tipo_operacion: 'ACCIONES',
        estado: 'ABIERTA'
      }).session(session);
      if (!acciones) throw _boom.default.badRequest('No se encontraron acciones abiertas para este ciclo.');
      if (doc.strike < acciones.precio_entrada) throw _boom.default.badRequest('El strike del Call debe ser mayor o igual al costo base.');
      doc.estado = 'CERRADA';
      doc.fecha_cierre = new Date();
      await doc.save({
        session
      });
      acciones.estado = 'CERRADA';
      acciones.fecha_cierre = new Date();
      await acciones.save({
        session
      });
      await session.commitTransaction();
      return {
        mensaje: 'Wheel completado. Acciones llamadas y ciclo cerrado.',
        posicion: doc
      };
    }
    throw _boom.default.badRequest('Acción inválida o no corresponde al tipo de posición.');
  } catch (error) {
    await session.abortTransaction();
    throw error.isBoom ? error : _boom.default.internal(error);
  } finally {
    session.endSession();
  }
};

// 4. RESUMEN DEL CICLO (CON P&L Y FECHA DE CÁLCULO)
exports.avanzar = avanzar;
const resumenCiclo = async ciclo_id => {
  const posiciones = await _Posicion.default.find({
    ciclo_id
  }).sort({
    createdAt: 1
  });
  if (posiciones.length === 0) throw _boom.default.notFound('No se encontró el ciclo.');
  let primasTotales = 0;
  let accionesAbiertas = false;
  let plRealizado = 0;
  posiciones.forEach(p => {
    if (p.tipo_operacion !== 'ACCIONES') primasTotales += p.prima_cobrada * 100 * p.contratos || 0;
    if (p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA') accionesAbiertas = true;
  });
  const callCerrado = posiciones.find(p => p.tipo_operacion === 'COVERED_CALL' && p.estado === 'CERRADA');
  const accionCerrada = posiciones.find(p => p.tipo_operacion === 'ACCIONES' && p.estado === 'CERRADA');
  if (callCerrado && accionCerrada) {
    const diferenciaAcciones = (callCerrado.strike - accionCerrada.precio_entrada) * 100 * callCerrado.contratos;
    plRealizado = diferenciaAcciones + primasTotales;
  }
  const calculado_en = new Date().toISOString();
  return {
    ciclo_id,
    estado_general: accionesAbiertas ? 'EN_PROCESO' : posiciones.some(p => p.estado === 'CERRADA' || p.estado === 'EXPIRADA') ? 'COMPLETADO' : 'INICIADO',
    calculado_en: calculado_en,
    primas_totales_cobradas: primasTotales,
    pl_realizado_estimado: plRealizado,
    historial: posiciones,
    nota: 'P&L = (Diferencia de precio de las acciones) + (Total de primas cobradas).'
  };
};

// 5. LISTAR
exports.resumenCiclo = resumenCiclo;
const listar = async (query = {}) => {
  const filtro = {};
  if (query.ticker) {
    filtro.ticker = String(query.ticker).toUpperCase();
  }
  if (query.estado) {
    filtro.estado = String(query.estado).toUpperCase();
  }
  if (query.ciclo_id) {
    filtro.ciclo_id = query.ciclo_id;
  }
  filtro.tipo_operacion = {
    $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES']
  };
  return await _Posicion.default.find(filtro).sort({
    createdAt: -1
  });
};

// 6. EJECUTAR EN ALPACA
//export const ejecutar = async (id) => {
exports.listar = listar;
const ejecutar = async (id, brokerMock = null) => {
  (0, _referenciasService.validarObjectId)(id);
  const doc = await _Posicion.default.findById(id);
  if (!doc) throw _boom.default.notFound('Posición no encontrada.');
  if (doc.estado !== 'BORRADOR' && doc.estado !== 'ABIERTA') {
    throw _boom.default.conflict(`Solo se puede ejecutar una posición ABIERTA (estado actual: ${doc.estado}).`);
  }
  if (doc.tipo_operacion === 'ACCIONES') {
    throw _boom.default.badRequest('No puedes enviar una orden de ACCIONES a Alpaca desde este endpoint.');
  }
  const tipoLetra = doc.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
  let simboloOCC = doc.simbolo_occ;
  if (!simboloOCC) {
    simboloOCC = (0, _occ.construirOCC)({
      ticker: doc.ticker,
      fecha_vencimiento: doc.fecha_vencimiento,
      tipo: tipoLetra,
      strike: doc.strike
    });
  }
  const ordenPayload = {
    symbol: simboloOCC,
    qty: String(doc.contratos),
    side: 'sell',
    type: 'market',
    time_in_force: 'day'
  };
  try {
    //const broker = getBroker('alpaca');
    //const respuestaAlpaca = await broker.enviarOrden(ordenPayload);
    const broker = brokerMock || (0, _index.getBroker)('alpaca');
    const respuestaAlpaca = await broker.enviarOrden(ordenPayload);
    doc.estado = 'ENVIADA';
    doc.broker = {
      nombre: 'ALPACA',
      orden_id: respuestaAlpaca.id,
      estado_orden: respuestaAlpaca.status,
      enviada_en: new Date()
    };
    await doc.save();
    return {
      message: 'Orden enviada a Alpaca exitosamente.',
      estado: doc.estado,
      orden_id: respuestaAlpaca.id,
      alpaca: respuestaAlpaca
    };
  } catch (error) {
    if (error.message && error.message.includes('market hours')) {
      throw _boom.default.badRequest('La bolsa de valores está cerrada. Las órdenes de opciones solo se pueden enviar de 9:30 AM a 4:00 PM (hora de Nueva York).');
    }
    throw _boom.default.badGateway(`Alpaca rechazó la orden: ${error.message}`);
  }
};

// 7. ESTADO EN VIVO (Te dice cuánto estás ganando AHORA MISMO)
//export const estadoEnVivo = async (ciclo_id) => {
exports.ejecutar = ejecutar;
const estadoEnVivo = async (ciclo_id, brokerMock = null) => {
  const posiciones = await _Posicion.default.find({
    ciclo_id,
    estado: {
      $in: ['ABIERTA', 'ASIGNADA']
    }
  });
  if (posiciones.length === 0) throw _boom.default.notFound('No hay posiciones abiertas en este ciclo.');
  const ticker = posiciones[0].ticker;
  const broker = brokerMock || (0, _index.getBroker)('alpaca');
  let precioActual;
  try {
    const spots = await broker.obtenerSpot([ticker]);
    precioActual = spots[ticker];
  } catch (error) {
    throw _boom.default.badGateway(`No se pudo obtener el precio actual de ${ticker}: ${error.message}`);
  }
  if (!precioActual) throw _boom.default.badGateway(`No se encontró precio actual para ${ticker}.`);
  let plFlotante = 0;
  let detalles = [];
  posiciones.forEach(p => {
    if (p.tipo_operacion === 'CASH_SECURED_PUT') {
      const valorIntrinseco = Math.max(p.strike - precioActual, 0);
      const gananciaPrima = p.prima_cobrada - valorIntrinseco;
      const gananciaTotal = gananciaPrima * 100 * p.contratos;
      plFlotante += gananciaTotal;
      detalles.push({
        tipo: 'PUT VENDIDO',
        strike: p.strike,
        prima_cobrada: p.prima_cobrada,
        valor_actual: Number(valorIntrinseco.toFixed(2)),
        ganancia_flotante: Number(gananciaTotal.toFixed(2))
      });
    } else if (p.tipo_operacion === 'ACCIONES') {
      const diferencia = precioActual - p.precio_entrada;
      const gananciaTotal = diferencia * 100 * p.contratos;
      plFlotante += gananciaTotal;
      detalles.push({
        tipo: 'ACCIONES',
        precio_entrada: p.precio_entrada,
        precio_actual: precioActual,
        ganancia_flotante: Number(gananciaTotal.toFixed(2))
      });
    } else if (p.tipo_operacion === 'COVERED_CALL') {
      const valorIntrinseco = Math.max(precioActual - p.strike, 0);
      const gananciaPrima = p.prima_cobrada - valorIntrinseco;
      const gananciaTotal = gananciaPrima * 100 * p.contratos;
      plFlotante += gananciaTotal;
      detalles.push({
        tipo: 'CALL VENDIDO',
        strike: p.strike,
        prima_cobrada: p.prima_cobrada,
        valor_actual: Number(valorIntrinseco.toFixed(2)),
        ganancia_flotante: Number(gananciaTotal.toFixed(2))
      });
    }
  });
  return {
    ciclo_id,
    ticker,
    precio_actual: precioActual,
    calculado_en: new Date().toISOString(),
    pl_flotante_total: Number(plFlotante.toFixed(2)),
    mensaje: plFlotante >= 0 ? `¡Estás ganando $${plFlotante.toFixed(2)}!` : `Vas perdiendo $${Math.abs(plFlotante).toFixed(2)}`,
    detalles
  };
};
exports.estadoEnVivo = estadoEnVivo;
