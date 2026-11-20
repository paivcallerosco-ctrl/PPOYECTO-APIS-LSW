import boom from '@hapi/boom';
import mongoose from 'mongoose';
import Posicion from '../models/Posicion.js';
import { griegas } from '../quant/valuar.js';
import { validarObjectId, validarReferencias } from './referencias.service.js';
import { etiquetaBroker, getBroker, getBrokerDeOrden, nombreParaGuardar } from './brokers/index.js';
import { construirOCC, leerOCC } from '../utils/occ.js';
import { apartar as apartarOrden, liberar as liberarOrden, enviarSinDuplicar } from './ordenSegura.service.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
const MULTIPLICADOR = 100; // 1 contrato = 100 acciones
const TIPOS_OPCION = ['CASH_SECURED_PUT', 'COVERED_CALL'];
const TASA_POR_DEFECTO = 0.05;
const VOL_POR_DEFECTO = 0.30;

// La prima ya se cobró (la orden se llenó o se registró como hecha)
const PRIMA_COBRADA = ['ABIERTA', 'ASIGNADA', 'EXPIRADA', 'CERRADA', 'RECOMPRADA'];
// La opción ya terminó: su prima (menos lo que costó recomprarla, si se recompró) es ganancia realizada
const OPCION_TERMINADA = ['ASIGNADA', 'EXPIRADA', 'CERRADA', 'RECOMPRADA'];
// Estado de la orden en Alpaca → estado de la posición
const ESTADO_POR_ORDEN = { filled: 'ABIERTA', canceled: 'CANCELADA', expired: 'CANCELADA', rejected: 'CANCELADA' };

// Paginación de los listados
const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAX = 200;

// Regla del 50%: con la mitad de la prima ya ganada conviene recomprar y liberar el capital
const META_CIERRE = 0.5;
// Contrato nuevo al rolar: delta ≈ 0.30, 30-45 días, spread aceptable (igual que la recomendación del Wheel)
const ROL_DELTA = { min: 0.15, max: 0.40, objetivo: 0.30 };
const ROL_VENTANA = { desde: 30, hasta: 45, objetivo: 35 };
const ROL_SPREAD_MAX = 0.20;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
// Estados de una orden de Alpaca con los que ya no se va a llenar
const ORDEN_MUERTA = ['canceled', 'expired', 'rejected'];

// [explicación] Redondea un número a 2 decimales (dinero). Ej: r2(415.00000001) → 415.
const r2 = (x) => Number(Number(x).toFixed(2));
// [explicación] true si el valor SÍ vino (no es undefined, null ni texto vacío). Sirve para saber si un campo opcional se mandó.
const presente = (v) => v !== undefined && v !== null && v !== '';

// [explicación] Convierte la fecha de vencimiento en años que faltan (T de Black-Scholes). Fecha inválida → null; vencida → negativo.
const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};

// Número opcional dentro de un rango; si no viene se usa el valor por defecto.
// [explicación] Valida un número opcional (volatilidad, tasa): si no vino usa el valor por defecto; si viene fuera de [min, max] lanza 400.
const numeroEnRango = (valor, nombre, { min, max, porDefecto, minIncluido = false }) => {
    if (!presente(valor)) return porDefecto;
    const n = Number(valor);
    const arriba = minIncluido ? n >= min : n > min;
    if (!Number.isFinite(n) || !arriba || n > max) {
        throw boom.badRequest(`${nombre} debe ser un número ${minIncluido ? 'mayor o igual a' : 'mayor que'} ${min} y hasta ${max}.`);
    }
    return n;
};

// [explicación] true si la posición es una opción (put o call) y no las ACCIONES del ciclo.
const esOpcion = (p) => p.tipo_operacion !== 'ACCIONES';
// [explicación] Prima total en dólares de una opción: prima por acción × 100 × contratos.
const primaTotal = (p) => (Number(p.prima_cobrada) || 0) * MULTIPLICADOR * (Number(p.contratos) || 0);
// Prima que se quedó por acción: lo cobrado menos lo que costó recomprarla (0 si no se recompró)
// [explicación] Prima que te quedaste por acción: lo cobrado menos lo que pagaste al recomprarla (si se recompró).
const primaNeta = (p) => (Number(p.prima_cobrada) || 0) - (p.estado === 'RECOMPRADA' ? Number(p.prima_recompra) || 0 : 0);
// Ganancia realizada de una opción terminada (USD)
// [explicación] Ganancia ya realizada (USD) de una opción terminada: prima neta × 100 × contratos.
const realizadoOpcion = (p) => primaNeta(p) * MULTIPLICADOR * (Number(p.contratos) || 0);
// [explicación] Busca en el ciclo el put que fue ASIGNADO (el que te hizo comprar las acciones).
const putAsignadoDe = (posiciones) =>
    posiciones.find((p) => p.tipo_operacion === 'CASH_SECURED_PUT' && p.estado === 'ASIGNADA');

// Costo base por acción del ciclo (CLAUDE.md): K del put asignado − Σ primas cobradas por acción (put + calls).
// Ciclos viejos sin put asignado: precio_entrada (que entonces ya traía descontada la prima del put).
// Las calls recompradas cuentan con su prima neta; los puts rolados (recomprados antes del put asignado) también bajan
// el costo base con lo que dejaron.
// [explicación] Costo base por acción del ciclo: strike del put asignado − todas las primas cobradas (put, puts rolados y calls).
// Es el precio mínimo al que conviene vender las acciones con la call para no perder.
const costoBaseCiclo = (posiciones) => {
    const primasCalls = posiciones
        .filter((p) => p.tipo_operacion === 'COVERED_CALL' && PRIMA_COBRADA.includes(p.estado))
        .reduce((a, p) => a + primaNeta(p), 0);
    const putsRolados = posiciones
        .filter((p) => p.tipo_operacion === 'CASH_SECURED_PUT' && p.estado === 'RECOMPRADA')
        .reduce((a, p) => a + primaNeta(p), 0);
    const put = putAsignadoDe(posiciones);
    if (put) return put.strike - (Number(put.prima_cobrada) || 0) - putsRolados - primasCalls;
    const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES');
    return acciones ? Number(acciones.precio_entrada) - primasCalls : null;
};

// Precio por acción al que se compraron las acciones: el strike del put asignado.
// [explicación] Precio por acción al que se compraron las acciones: el strike del put asignado.
const precioCompraAcciones = (posiciones, acciones) => {
    const put = putAsignadoDe(posiciones);
    return put ? put.strike : Number(acciones.precio_entrada);
};

// Recalcula y guarda el costo base de las acciones abiertas del ciclo (después de llenar o cancelar una call).
// [explicación] Recalcula y guarda en Mongo el costo base de las acciones abiertas del ciclo (después de llenar, cancelar o borrar una call).
const actualizarCostoBaseAcciones = async (ciclo_id) => {
    const posiciones = await Posicion.find({ ciclo_id });
    const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA');
    if (!acciones) return;
    acciones.costo_base_ajustado = r2(costoBaseCiclo(posiciones));
    await acciones.save();
};

// 1. ANÁLISIS (sin guardar)
// [explicación] POST /analizar. Calcula SIN guardar: delta, theta, capital necesario, rendimiento anualizado, probabilidad de asignación
// y punto de equilibrio de un put en efectivo o una call cubierta (Black-Scholes con volatilidad y tasa).
export const analizar = (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, precio_subyacente } = body;

    if (!TIPOS_OPCION.includes(tipo_operacion)) {
        throw boom.badRequest('tipo_operacion debe ser CASH_SECURED_PUT o COVERED_CALL.');
    }

    const T = calcularT(fecha_vencimiento);
    if (!(T > 0)) throw boom.badRequest('fecha_vencimiento es obligatoria y debe ser futura.');

    const S = Number(precio_subyacente);
    if (!(S > 0) || !Number.isFinite(S)) throw boom.badRequest('precio_subyacente es obligatorio y debe ser mayor a 0.');

    const K = Number(strike);
    if (!(K > 0) || !Number.isFinite(K)) throw boom.badRequest('strike debe ser mayor a 0.');

    const prima = Number(prima_cobrada);
    if (!Number.isFinite(prima) || prima < 0) throw boom.badRequest('prima_cobrada debe ser un número mayor o igual a 0.');

    const cant = presente(contratos) ? Number(contratos) : 1;
    if (!Number.isInteger(cant) || cant < 1) throw boom.badRequest('contratos debe ser un entero mayor o igual a 1.');

    // Antes: Number(volatilidad) || 0.30 aceptaba volatilidades negativas (gamma negativa y theta positiva)
    const sigma = numeroEnRango(body.volatilidad, 'volatilidad', { min: 0, max: 5, porDefecto: VOL_POR_DEFECTO });
    const r = numeroEnRango(body.tasa_libre_riesgo, 'tasa_libre_riesgo', { min: -0.1, max: 1, porDefecto: TASA_POR_DEFECTO, minIncluido: true });
    const supuestos = [];
    if (!presente(body.volatilidad)) supuestos.push(`No mandaste volatilidad: se usó ${VOL_POR_DEFECTO}.`);
    if (!presente(body.tasa_libre_riesgo)) supuestos.push(`No mandaste tasa_libre_riesgo: se usó ${TASA_POR_DEFECTO}.`);

    const tipoOpcion = tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
    const g = griegas(tipoOpcion, S, K, T, r, sigma, 0);

    const capital_asegurado = tipo_operacion === 'CASH_SECURED_PUT' ? K * MULTIPLICADOR * cant : S * MULTIPLICADOR * cant;
    const rendimientoPeriodo = (prima * MULTIPLICADOR * cant) / capital_asegurado;
    const rendimiento_anualizado = rendimientoPeriodo / T;

    // Put: breakeven = K − prima. Call cubierta comprando hoy las acciones: S − prima.
    const punto_equilibrio = tipo_operacion === 'CASH_SECURED_PUT' ? K - prima : S - prima;

    return {
        ticker, tipo_operacion, strike: K, fecha_vencimiento, precio_subyacente: S, T: Number(T.toFixed(6)),
        analisis: {
            griegas: { delta: Number(g.delta.toFixed(4)), theta: Number(g.theta.toFixed(4)) },
            capital_asegurado: r2(capital_asegurado),
            ingreso_prima_total: r2(prima * MULTIPLICADOR * cant),
            rendimiento_anualizado: r2(rendimiento_anualizado * 100),
            probabilidad_asignacion: r2(Math.abs(g.delta) * 100),
            punto_equilibrio: r2(punto_equilibrio),
        },
        supuestos,
    };
};

// 2. CREAR (put en efectivo o call cubierta sobre las acciones del ciclo)
// Por defecto queda en BORRADOR: así no existe como ABIERTA hasta que Alpaca la llene (/ejecutar → /seguimiento).
// Con simulacion: true queda ABIERTA sin pasar por Alpaca (para probar el ciclo completo con /avanzar).
// [explicación] POST /estrategias/wheel. Guarda un put en efectivo (abre ciclo nuevo) o una call cubierta (sobre las acciones del ciclo).
// Queda en BORRADOR hasta /ejecutar; con simulacion:true queda ABIERTA sin broker. La call valida: acciones abiertas,
// mismo ticker, una sola call a la vez, contratos = acciones y strike ≥ costo base. Usa transacción de Mongo.
export const crear = async (body = {}) => {
    const { ticker, tipo_operacion, strike, fecha_vencimiento, prima_cobrada, contratos, fecha_apertura, ciclo_id, estrategia_id } = body;
    const simulacion = body.simulacion === true;

    if (!TIPOS_OPCION.includes(tipo_operacion)) {
        throw boom.badRequest('tipo_operacion debe ser CASH_SECURED_PUT o COVERED_CALL (las ACCIONES se crean solas al asignar el put).');
    }
    const tickerNorm = String(ticker ?? '').trim().toUpperCase();
    if (!tickerNorm) throw boom.badRequest('ticker es obligatorio.');

    const K = Number(strike);
    if (!(K > 0) || !Number.isFinite(K)) throw boom.badRequest('strike debe ser un número mayor a 0.');

    // En BORRADOR la prima es opcional: /ejecutar usa la de la cadena si no viene. En simulación es obligatoria.
    let prima = null;
    if (presente(prima_cobrada) || simulacion) {
        prima = Number(prima_cobrada);
        if (!Number.isFinite(prima) || prima < 0) throw boom.badRequest('prima_cobrada debe ser un número mayor o igual a 0.');
    }

    const cant = presente(contratos) ? Number(contratos) : 1;
    if (!Number.isInteger(cant) || cant < 1) throw boom.badRequest('contratos debe ser un entero mayor o igual a 1.');

    if (presente(estrategia_id)) await validarReferencias({ estrategia_id: String(estrategia_id) });

    const datos = {
        ticker: tickerNorm, tipo_operacion, strike: K, fecha_vencimiento, prima_cobrada: prima, contratos: cant,
        fecha_apertura: presente(fecha_apertura) ? fecha_apertura : new Date(),
        estado: simulacion ? 'ABIERTA' : 'BORRADOR',
        primas_totales: r2((prima ?? 0) * MULTIPLICADOR * cant), // r2: 4.15 × 100 daba 415.00000000000006
        estrategia_id: presente(estrategia_id) ? String(estrategia_id) : null,
    };

    // Put en efectivo: abre un ciclo nuevo (o el que manden)
    if (tipo_operacion === 'CASH_SECURED_PUT') {
        try {
            return await new Posicion({
                ...datos,
                ciclo_id: presente(ciclo_id) ? String(ciclo_id) : new mongoose.Types.ObjectId().toString(),
                costo_base_ajustado: prima === null ? null : r2(K - prima), // breakeven del put
            }).save();
        } catch (error) {
            if (error.name === 'ValidationError' || error.name === 'CastError') throw boom.badRequest(error.message);
            throw boom.internal(error);
        }
    }

    // Call cubierta: solo sobre acciones abiertas del mismo ciclo, cubriéndolas completas y con K ≥ costo base
    if (!presente(ciclo_id)) {
        throw boom.badRequest('ciclo_id es obligatorio para una COVERED_CALL (es el ciclo del put asignado).');
    }
    const ciclo = String(ciclo_id);

    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const posiciones = await Posicion.find({ ciclo_id: ciclo }).session(session);
        const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA');

        if (!acciones) throw boom.badRequest('No tienes acciones abiertas en este ciclo. Debes asignar un Put primero.');
        if (acciones.ticker !== tickerNorm) {
            throw boom.badRequest(`El ticker de la call (${tickerNorm}) no coincide con el de las acciones del ciclo (${acciones.ticker}).`);
        }
        if (posiciones.some((p) => p.tipo_operacion === 'COVERED_CALL' && ['BORRADOR', 'ENVIADA', 'ABIERTA'].includes(p.estado))) {
            throw boom.conflict('Ya hay una call cubierta abierta en este ciclo: espera a que expire o se ejerza.');
        }
        if (cant !== acciones.contratos) {
            throw boom.badRequest(
                `La call debe cubrir exactamente las acciones del ciclo: ${acciones.contratos} contrato(s) ` +
                `(${acciones.contratos * MULTIPLICADOR} acciones). Más contratos serían calls descubiertas.`
            );
        }

        const costoBase = costoBaseCiclo(posiciones);
        if (costoBase !== null && K < costoBase) {
            throw boom.badRequest(
                `El strike de la call (${K}) debe ser mayor o igual al costo base (${r2(costoBase)}): ` +
                'si la ejercen, venderías las acciones con pérdida.'
            );
        }

        // La prima solo baja el costo base cuando ya se cobró. En BORRADOR lo recalcula /seguimiento al llenarse.
        const nuevoCostoBase = costoBase === null ? null : r2(costoBase - (simulacion ? prima : 0));
        const guardado = await new Posicion({
            ...datos,
            ciclo_id: ciclo,
            costo_base_ajustado: nuevoCostoBase,
        }).save({ session });

        if (simulacion) {
            // Antes: acciones.costo_base_ajustado (null) - prima daba un costo base negativo
            acciones.costo_base_ajustado = nuevoCostoBase;
            await acciones.save({ session });
        }

        await session.commitTransaction();
        return guardado;
    } catch (error) {
        await session.abortTransaction();
        if (error.isBoom) throw error;
        if (error.name === 'ValidationError' || error.name === 'CastError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    } finally {
        session.endSession();
    }
};

// 3. AVANZAR (ASIGNAR el put, EJERCER la call o EXPIRAR cualquiera de las dos)
// [explicación] PUT /:id/avanzar. Registra qué pasó al vencer: ASIGNAR (put → crea las ACCIONES), EJERCER (call → vende acciones y
// cierra el ciclo) o EXPIRAR (te quedas la prima). Solo con la posición ABIERTA. Cancela órdenes de cerrar/rolar pendientes.
export const avanzar = async (id, body = {}) => {
    validarObjectId(id);
    const accion = String(body?.accion ?? '').trim().toUpperCase();
    if (!['ASIGNAR', 'EXPIRAR', 'EJERCER'].includes(accion)) {
        throw boom.badRequest('accion debe ser ASIGNAR, EXPIRAR o EJERCER.');
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const doc = await Posicion.findById(id).session(session);
        if (!doc) throw boom.notFound('Posición no encontrada.');
        if (doc.tipo_operacion === 'ACCIONES') {
            throw boom.badRequest('Las ACCIONES no se avanzan: se cierran solas al ejercer la call cubierta.');
        }
        if (doc.estado === 'BORRADOR') {
            throw boom.conflict(
                'La posición está en BORRADOR: todavía no existe en Alpaca. Mándala con POST /estrategias/wheel/{id}/ejecutar ' +
                '(o créala con "simulacion": true para probar el ciclo sin Alpaca).'
            );
        }
        if (doc.estado === 'ENVIADA') {
            throw boom.conflict('La orden de esta posición sigue pendiente en el broker: consulta /seguimiento hasta que se llene.');
        }
        if (doc.estado !== 'ABIERTA') throw boom.conflict(`La posición ya no está abierta (estado: ${doc.estado}).`);

        const ahora = new Date();
        // Si había una orden de cerrar o rolar esperando, ya no aplica: la opción venció o la asignaron
        for (const o of doc.operaciones ?? []) {
            if (o.estado === 'PENDIENTE') {
                o.estado = 'CANCELADA';
                o.actualizada_en = ahora;
            }
        }

        if (accion === 'EXPIRAR') {
            doc.estado = 'EXPIRADA';
            doc.fecha_cierre = ahora;
            await doc.save({ session });
            await session.commitTransaction();
            return {
                mensaje: doc.tipo_operacion === 'COVERED_CALL'
                    ? 'Call expirada: conservas la prima y las acciones; puedes vender otra call.'
                    : 'Put expirado: prima asegurada, ciclo terminado.',
                posicion: doc,
            };
        }

        if (accion === 'ASIGNAR' && doc.tipo_operacion === 'CASH_SECURED_PUT') {
            doc.estado = 'ASIGNADA';
            doc.fecha_cierre = ahora;
            await doc.save({ session });

            // Las acciones se compran al strike; el costo base descuenta la prima y lo que dejaron los puts rolados
            // antes de este (spec the-wheel). Antes solo restaba la prima: un put rolado daba 316 en vez de 313.85.
            const putsRolados = (await Posicion.find({ ciclo_id: doc.ciclo_id }).session(session))
                .filter((p) => p.tipo_operacion === 'CASH_SECURED_PUT' && p.estado === 'RECOMPRADA')
                .reduce((a, p) => a + primaNeta(p), 0);
            const acciones = new Posicion({
                ticker: doc.ticker, tipo_operacion: 'ACCIONES', contratos: doc.contratos,
                precio_entrada: doc.strike,
                costo_base_ajustado: r2(doc.strike - doc.prima_cobrada - putsRolados),
                fecha_apertura: ahora, estado: 'ABIERTA',
                ciclo_id: doc.ciclo_id, primas_totales: doc.primas_totales,
            });
            await acciones.save({ session });
            await session.commitTransaction();
            return { mensaje: 'Put asignado: compraste las acciones al strike; costo base = strike − prima.', nueva_posicion: acciones };
        }

        if (accion === 'EJERCER' && doc.tipo_operacion === 'COVERED_CALL') {
            const acciones = await Posicion.findOne({ ciclo_id: doc.ciclo_id, tipo_operacion: 'ACCIONES', estado: 'ABIERTA' }).session(session);
            if (!acciones) throw boom.badRequest('No se encontraron acciones abiertas para este ciclo.');
            // La regla K ≥ costo base se valida al CREAR la call. Aquí no: la asignación la decide el broker
            // y el sistema tiene que poder registrarla.

            doc.estado = 'CERRADA';
            doc.fecha_cierre = ahora;
            await doc.save({ session });

            acciones.estado = 'CERRADA';
            acciones.fecha_cierre = ahora;
            await acciones.save({ session });

            await session.commitTransaction();
            return { mensaje: 'Wheel completado: las acciones se vendieron al strike de la call y el ciclo se cerró.', posicion: doc };
        }

        throw boom.badRequest(
            `La acción ${accion} no corresponde a una posición ${doc.tipo_operacion} ` +
            '(ASIGNAR = put, EJERCER = call cubierta, EXPIRAR = ambas).'
        );
    } catch (error) {
        await session.abortTransaction();
        throw error.isBoom ? error : boom.internal(error);
    } finally {
        session.endSession();
    }
};

// 4. RESUMEN DEL CICLO (P/L realizado)
// P/L realizado = primas de las opciones que ya terminaron + (K de la call − K del put) × 100 × contratos
// si las acciones se vendieron. Antes se sumaba la prima del put dos veces (ya venía dentro de precio_entrada)
// y un put expirado reportaba P/L 0.
// [explicación] GET /ciclos/:ciclo_id/resumen. P&L REALIZADO del ciclo: primas cobradas y realizadas, costos de recompra,
// ganancia de las acciones (strike call − strike put) y costo base. Incluye el historial de posiciones.
export const resumenCiclo = async (ciclo_id) => {
    const id = String(ciclo_id ?? '').trim();
    if (!id) throw boom.badRequest('ciclo_id es obligatorio.');

    const posiciones = await Posicion.find({ ciclo_id: id }).sort({ createdAt: 1 });
    if (posiciones.length === 0) throw boom.notFound('No se encontró el ciclo.');

    const opciones = posiciones.filter(esOpcion);
    const primasCobradas = opciones.filter((p) => PRIMA_COBRADA.includes(p.estado)).reduce((a, p) => a + primaTotal(p), 0);
    const primasRealizadas = opciones.filter((p) => OPCION_TERMINADA.includes(p.estado)).reduce((a, p) => a + realizadoOpcion(p), 0);
    const costosRecompra = opciones.filter((p) => p.estado === 'RECOMPRADA')
        .reduce((a, p) => a + (Number(p.prima_recompra) || 0) * MULTIPLICADOR * p.contratos, 0);

    const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES');
    const callEjercida = posiciones.find((p) => p.tipo_operacion === 'COVERED_CALL' && p.estado === 'CERRADA');
    let plAcciones = 0;
    if (acciones && acciones.estado === 'CERRADA' && callEjercida) {
        plAcciones = (callEjercida.strike - precioCompraAcciones(posiciones, acciones)) * MULTIPLICADOR * acciones.contratos;
    }

    const accionesAbiertas = acciones?.estado === 'ABIERTA';
    const hayAbiertas = posiciones.some((p) => ['BORRADOR', 'ENVIADA', 'ABIERTA'].includes(p.estado));
    const costoBase = costoBaseCiclo(posiciones);

    return {
        ciclo_id: id,
        estado_general: accionesAbiertas ? 'EN_PROCESO' : (hayAbiertas ? 'INICIADO' : 'COMPLETADO'),
        calculado_en: new Date().toISOString(),
        primas_totales_cobradas: r2(primasCobradas),
        primas_realizadas: r2(primasRealizadas),
        costos_recompra: r2(costosRecompra),
        pl_acciones_realizado: r2(plAcciones),
        pl_realizado_estimado: r2(primasRealizadas + plAcciones),
        costo_base_ajustado: costoBase === null ? null : r2(costoBase),
        historial: posiciones,
        nota: 'P/L realizado = primas de opciones ya terminadas (expiradas, asignadas, ejercidas o recompradas, '
            + 'estas últimas menos lo que costó recomprarlas) + (strike de la call − strike del put) × 100 × contratos '
            + 'cuando las acciones se vendieron.',
    };
};

// 5. LISTAR (?ticker=&estado=&ciclo_id=&estrategia_id=&limite=&pagina=)
// [explicación] GET /estrategias/wheel. Lista posiciones con filtros (ticker, estado, ciclo_id, estrategia_id) y paginación (limite, pagina).
export const listar = async (query = {}) => {
    const filtro = { tipo_operacion: { $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'] } };
    if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
    if (presente(query.ciclo_id)) filtro.ciclo_id = String(query.ciclo_id).trim();
    if (presente(query.estrategia_id)) filtro.estrategia_id = String(query.estrategia_id).trim();
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || LIMITE_POR_DEFECTO, 1), LIMITE_MAX);
    const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);

    const [total, items] = await Promise.all([
        Posicion.countDocuments(filtro),
        Posicion.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);

    return { total, pagina, limite, items };
};

// Cotización actual (bid/ask) de la opción en Alpaca. null si no hay datos.
// [explicación] Pide al broker el bid/ask actual de la opción y regresa { bid, ask, mid }. Sin cotización (mercado cerrado) → null.
const cotizacion = async (broker, doc, simboloOCC) => {
    try {
        const vencimiento = new Date(doc.fecha_vencimiento).toISOString().slice(0, 10);
        const tipo = doc.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
        const crudo = await broker.obtenerCadena(doc.ticker, { vencimiento, tipo, strike_gte: doc.strike, strike_lte: doc.strike });
        const q = crudo?.snapshots?.[simboloOCC]?.latestQuote;
        const bid = Number(q?.bp);
        const ask = Number(q?.ap);
        if (!(bid > 0) || !(ask >= bid)) return null;
        return { bid, ask, mid: (bid + ask) / 2 };
    } catch {
        return null;
    }
};

// Incremento de precio de opciones: $0.01 debajo de $3 y $0.05 desde $3 (AAPL, MSFT y la mayoría del programa penny)
// [explicación] Redondea un precio al incremento válido de opciones: $0.01 abajo de $3 y $0.05 desde $3 (si no, el broker rechaza la orden).
const redondearTick = (precio) => {
    const tick = precio < 3 ? 0.01 : 0.05;
    return r2(Math.round(precio / tick) * tick);
};

// Precio límite de la venta:
//  - precio_limite numérico → ese
//  - precio_limite "BID" o "MID" → de la cadena de Alpaca
//  - sin precio_limite → la prima_cobrada de la posición, o el MID si la posición no trae prima
// [explicación] Decide el precio límite de la VENTA al ejecutar: el número que mandes, "BID"/"MID" de la cadena, la prima guardada
// o el MID. Nunca abajo del bid. Regresa { limite, origen } para explicar de dónde salió.
const resolverLimite = (doc, body, cot) => {
    const pedido = body?.precio_limite;
    let modo;
    if (presente(pedido)) {
        const n = Number(pedido);
        if (Number.isFinite(n)) {
            if (!(n > 0)) throw boom.badRequest('precio_limite debe ser mayor a 0.');
            return { limite: r2(n), origen: 'PRECIO_LIMITE' };
        }
        modo = String(pedido).trim().toUpperCase();
        if (!['BID', 'MID'].includes(modo)) throw boom.badRequest('precio_limite debe ser un número, "BID" o "MID".');
    } else if (Number(doc.prima_cobrada) > 0) {
        return { limite: r2(doc.prima_cobrada), origen: 'PRIMA_DE_LA_POSICION' };
    } else {
        modo = 'MID';
    }

    if (!cot) {
        throw boom.badData(
            `Alpaca no tiene cotización de ${doc.ticker} ${doc.strike} ahora (¿mercado cerrado?): ` +
            'manda precio_limite con un número o crea la posición con prima_cobrada.'
        );
    }
    // Nunca abajo del bid: vender más barato que el bid es regalar prima
    const limite = modo === 'BID' ? r2(cot.bid) : Math.max(redondearTick(cot.mid), r2(cot.bid));
    return { limite, origen: `${modo} de Alpaca (bid ${cot.bid}, ask ${cot.ask})` };
};

// Antes de mandar la orden: ¿alcanza el colateral (put) o están las acciones en Alpaca (call)?
// Así el usuario recibe un 422 claro en vez del 502 con el rechazo de Alpaca.
// [explicación] Revisa ANTES de mandar la orden: put → que alcance el poder de compra (colateral); call → que tengas las 100×contratos
// acciones en el broker. Así devuelve un 422 claro en vez del rechazo del broker.
const verificarAntesDeEnviar = async (broker, doc, cot, limite) => {
    const necesitaAcciones = doc.contratos * MULTIPLICADOR;

    if (doc.tipo_operacion === 'CASH_SECURED_PUT') {
        const cuenta = await broker.obtenerCuenta();
        const disponible = Number(cuenta?.options_buying_power ?? cuenta?.buying_power);
        if (!Number.isFinite(disponible)) return; // sin dato: decide Alpaca

        // Alpaca aparta (strike − prima) × 100 por contrato, con la prima de mercado (bid) si es mayor al límite
        const prima = Math.max(limite, cot?.bid ?? 0);
        const requerido = (doc.strike - prima) * necesitaAcciones;
        if (requerido > disponible) {
            throw boom.badData(
                `No alcanza el poder de compra para opciones: el put necesita ~$${r2(requerido)} de colateral ` +
                `y tienes $${r2(disponible)}. Baja el strike, los contratos o libera colateral.`
            );
        }
        return;
    }

    // Call cubierta: Alpaca exige tener las acciones; sin ellas sería una call descubierta
    const posiciones = await broker.obtenerPosiciones();
    const enAlpaca = (posiciones ?? []).find((p) => String(p.symbol).toUpperCase() === doc.ticker && p.asset_class === 'us_equity');
    const tiene = enAlpaca ? Number(enAlpaca.qty) : 0;
    if (!(tiene >= necesitaAcciones)) {
        throw boom.badData(`Para vender la call cubierta necesitas ${necesitaAcciones} acciones de ${doc.ticker} en Alpaca y tienes ${tiene}.`);
    }
};

// ---------- Envío seguro de órdenes ----------

// Posiciones mandadas al broker de la petición (x-broker; sin cabecera, Alpaca). Las viejas sin nombre cuentan como Alpaca.
// [explicación] Nombres con que se pudo guardar un broker en Mongo (las posiciones viejas sin nombre cuentan como Alpaca).
const nombresDe = (nombre) => (nombre === 'ALPACA' ? [null, 'ALPACA', 'alpaca'] : [nombre, nombre.toLowerCase()]);
// [explicación] Filtro de Mongo: solo posiciones mandadas al broker de esta petición (cabecera x-broker).
const filtroBroker = () => ({ 'broker.nombre': { $in: nombresDe(nombreParaGuardar('alpaca')) } });
// [explicación] true si la posición se mandó al broker de esta petición.
const esDelBroker = (p) => nombresDe(nombreParaGuardar('alpaca')).includes(p.broker?.nombre ?? null);

// La operación de cerrar o rolar que sigue esperando en Alpaca (null si no hay)
// [explicación] Regresa la orden de CERRAR o ROLAR que sigue esperando en el broker, o null si no hay.
const operacionPendiente = (doc) => (doc.operaciones ?? []).find((o) => o.estado === 'PENDIENTE') ?? null;

// Candado y envío sin duplicar: la lógica está en ordenSegura.service.js (la comparten Wheel, PMCC, Ratio y Coberturas).
// apartar: solo una petición a la vez puede mandar una orden para esta posición; la otra recibe 409.
// [explicación] Candado: marca la posición como "mandando orden" en Mongo. Si otra petición ya la apartó, lanza 409 (evita órdenes dobles).
const apartar = (doc, condiciones = {}) =>
    apartarOrden(Posicion, doc, condiciones, `/estrategias/wheel/${doc._id}/seguimiento`);
// [explicación] Quita el candado de apartar() cuando termina el envío (salga bien o mal).
const liberar = (id) => liberarOrden(Posicion, id);

// 6. EJECUTAR EN ALPACA (orden límite de venta de la opción)
// body opcional: { precio_limite: número | "BID" | "MID" }
// [explicación] POST /:id/ejecutar. Manda al broker la orden límite de VENTA de la opción (sell to open). Pasos: valida estado,
// arma el símbolo OCC, pone candado, calcula precio límite, verifica colateral/acciones, envía con client_order_id
// único (wheel-{id}-abrir) y deja la posición ENVIADA con los datos de la orden.
export const ejecutar = async (id, body = {}) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);

    if (!doc) throw boom.notFound('Posición no encontrada.');
    if (doc.tipo_operacion === 'ACCIONES') {
        throw boom.badRequest('No puedes enviar una orden de ACCIONES a Alpaca desde este endpoint.');
    }
    if (doc.broker?.orden_id) {
        throw boom.conflict(`Esta posición ya tiene una orden en el broker (${doc.broker.orden_id}); consulta /seguimiento.`);
    }
    if (doc.estado !== 'BORRADOR' && doc.estado !== 'ABIERTA') {
        throw boom.conflict(`Solo se puede ejecutar una posición ABIERTA o en BORRADOR (estado actual: ${doc.estado}).`);
    }

    const tipoLetra = doc.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';

    let simboloOCC;
    try {
        simboloOCC = doc.simbolo_occ || construirOCC({
            ticker: doc.ticker,
            fecha_vencimiento: doc.fecha_vencimiento,
            tipo: tipoLetra,
            strike: doc.strike,
        });
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message); // antes: 500
        throw error;
    }

    // Candado: solo una petición puede seguir de aquí en adelante (la otra recibe 409 sin mandar nada)
    await apartar(doc, { 'broker.orden_id': { $in: [null] } });

    try {
        const broker = getBroker('alpaca');
        const cot = await cotizacion(broker, doc, simboloOCC);
        const { limite, origen } = resolverLimite(doc, body, cot);
        await verificarAntesDeEnviar(broker, doc, cot, limite);

        // Un solo id por posición: aunque se repita la petición, Alpaca no acepta una segunda orden con este id
        const clientOrderId = `wheel-${doc._id}-abrir`;
        const respuestaAlpaca = await enviarSinDuplicar(broker, {
            symbol: simboloOCC,
            qty: String(doc.contratos),
            side: 'sell',
            type: 'limit',
            limit_price: limite.toFixed(2),
            time_in_force: 'day',
            client_order_id: clientOrderId,
        });

        // Antes doc.broker y doc.simbolo_occ no existían en el esquema y Mongoose los descartaba al guardar
        doc.estado = 'ENVIADA';
        doc.simbolo_occ = simboloOCC;
        // La prima queda con el límite enviado; /seguimiento la cambia por el precio real de ejecución
        doc.prima_cobrada = limite;
        doc.primas_totales = r2(limite * MULTIPLICADOR * doc.contratos);
        if (doc.tipo_operacion === 'CASH_SECURED_PUT') doc.costo_base_ajustado = r2(doc.strike - limite);
        doc.broker = {
            nombre: nombreParaGuardar('alpaca'), // /seguimiento, /cerrar y /rolar usan este broker
            orden_id: respuestaAlpaca.id,
            estado_orden: String(respuestaAlpaca.status ?? '').toUpperCase(),
            enviada_en: new Date(),
            client_order_id: clientOrderId,
        };

        try {
            await doc.save();
        } catch (error) {
            // La orden YA está en Alpaca: se deja el id en la consola para poder rastrearla
            console.error(`wheel.ejecutar: la orden ${respuestaAlpaca.id} se envió a Alpaca pero no se pudo guardar en MongoDB.`, error);
            throw boom.internal(error);
        }

        return {
            message: 'Orden enviada a Alpaca exitosamente.',
            estado: doc.estado,
            orden_id: respuestaAlpaca.id,
            client_order_id: clientOrderId,
            simbolo_occ: simboloOCC,
            precio_limite: limite,
            origen_precio: origen,
            alpaca: respuestaAlpaca,
        };
    } finally {
        await liberar(doc._id);
    }
};

// 7. SEGUIMIENTO DE LA ORDEN (ENVIADA → ABIERTA cuando se llena, CANCELADA si no)
// [explicación] GET /:id/seguimiento. Pregunta al broker cómo va la orden: llena → ABIERTA con la prima real de ejecución;
// cancelada/expirada/rechazada → CANCELADA (o ABIERTA con los contratos que sí se llenaron). Si ya estaba ABIERTA
// y hay una orden de cerrar/rolar pendiente, revisa esa.
export const seguimiento = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);

    if (!doc) throw boom.notFound('Posición no encontrada.');
    if (!doc.broker?.orden_id) throw boom.badRequest('Esta posición no tiene una orden enviada al broker.');

    // La orden de apertura ya no está pendiente: no se vuelve a consultar. Si la posición está ABIERTA y tiene una
    // orden de cerrar o rolar esperando, se consulta ESA orden (es lo único que todavía puede cambiar).
    if (doc.estado !== 'ENVIADA') {
        const pendiente = doc.estado === 'ABIERTA' ? operacionPendiente(doc) : null;
        if (pendiente) return revisarOperacion(doc, pendiente);
        return {
            estado: doc.estado,
            orden: {
                id: doc.broker.orden_id,
                estado_orden: doc.broker.estado_orden ?? null,
                precio_ejecucion: doc.broker.precio_ejecucion ?? null,
            },
            ...(doc.operaciones?.length ? { operaciones: doc.operaciones.map(resumenOperacion) } : {}),
            desde_cache: true,
        };
    }

    const orden = await getBrokerDeOrden(doc.broker?.nombre).consultarOrden(doc.broker.orden_id);
    const estadoAlpaca = String(orden.status ?? '').toLowerCase();
    const llenado = Number(orden.filled_qty ?? 0);
    const precio = Number(orden.filled_avg_price);

    let nuevoEstado = ESTADO_POR_ORDEN[estadoAlpaca] ?? doc.estado;
    // Cancelada o expirada con una parte llenada: queda abierta solo por los contratos llenados
    if (nuevoEstado === 'CANCELADA' && llenado > 0) {
        nuevoEstado = 'ABIERTA';
        doc.contratos = llenado;
    }

    doc.estado = nuevoEstado;
    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.actualizada_en = new Date();

    // Con la orden llenada, la prima real es el precio de ejecución (no el límite que se pidió)
    if (nuevoEstado === 'ABIERTA' && Number.isFinite(precio) && precio > 0) {
        doc.broker.precio_ejecucion = precio;
        doc.prima_cobrada = precio;
        doc.primas_totales = r2(precio * MULTIPLICADOR * doc.contratos);
        if (doc.tipo_operacion === 'CASH_SECURED_PUT') doc.costo_base_ajustado = r2(doc.strike - precio);
    }
    if (nuevoEstado === 'CANCELADA') doc.fecha_cierre = new Date();

    await doc.save();

    // La prima de una call cambia el costo base de las acciones del ciclo
    if (doc.tipo_operacion === 'COVERED_CALL' && nuevoEstado !== 'ENVIADA') {
        await actualizarCostoBaseAcciones(doc.ciclo_id);
    }

    return { estado: doc.estado, orden_alpaca: orden };
};

// Valor actual por acción de una opción abierta: mid del broker; sin cotización, el valor intrínseco.
// [explicación] Cuánto vale HOY una opción abierta por acción: el mid del broker; sin cotización, su valor intrínseco.
const valorOpcionActual = async (broker, p, S) => {
    const tipo = p.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL';
    const intrinseco = tipo === 'PUT' ? Math.max(p.strike - S, 0) : Math.max(S - p.strike, 0);

    try {
        const occ = p.simbolo_occ || construirOCC({ ticker: p.ticker, fecha_vencimiento: p.fecha_vencimiento, tipo, strike: p.strike });
        const vencimiento = new Date(p.fecha_vencimiento).toISOString().slice(0, 10);
        const crudo = await broker.obtenerCadena(p.ticker, { vencimiento, tipo, strike_gte: p.strike, strike_lte: p.strike });
        const cotizacion = (crudo?.snapshots ?? {})[occ]?.latestQuote;
        const bid = Number(cotizacion?.bp);
        const ask = Number(cotizacion?.ap);
        if (bid > 0 && ask >= bid) return { valor: (bid + ask) / 2, fuente: `MERCADO (mid bid/ask de ${etiquetaBroker()})` };
    } catch (error) {
        console.warn(`wheel.estadoEnVivo: sin cotización de ${p.ticker} ${tipo} ${p.strike} (${error.message}); se usa el valor intrínseco.`);
    }

    return { valor: intrinseco, fuente: 'INTRINSECO (sin valor temporal: la ganancia real hoy es menor)' };
};

// 8. ESTADO EN VIVO (P/L del ciclo a precio de hoy)
// Solo cuenta lo que sigue ABIERTO. El put ASIGNADO ya no existe como opción: antes se sumaba su pérdida
// intrínseca y además la de las acciones (la misma caída contada dos veces).
// [explicación] GET /ciclos/:ciclo_id/vivo. P&L FLOTANTE del ciclo a precio de hoy: primas ya realizadas + ganancia/pérdida de lo
// abierto (acciones y opciones). Aplica la regla del 50%: sugiere cerrar si ya ganaste la mitad de la prima.
export const estadoEnVivo = async (ciclo_id) => {
    const id = String(ciclo_id ?? '').trim();
    if (!id) throw boom.badRequest('ciclo_id es obligatorio.');

    const posiciones = await Posicion.find({ ciclo_id: id });
    const abiertas = posiciones.filter((p) => p.estado === 'ABIERTA');
    if (abiertas.length === 0) throw boom.notFound('No hay posiciones abiertas en este ciclo.');

    const ticker = abiertas[0].ticker;
    const broker = getBroker('alpaca');

    let precioActual;
    try {
        const spots = await broker.obtenerSpot([ticker]);
        precioActual = Number(spots[ticker]);
    } catch (error) {
        if (error.isBoom && error.output.statusCode === 503) throw error;
        throw boom.badGateway(`No se pudo obtener el precio actual de ${ticker}: ${error.message}`);
    }
    if (!(precioActual > 0)) throw boom.badGateway(`No se encontró precio actual para ${ticker}.`);

    const primasRealizadas = posiciones
        .filter((p) => esOpcion(p) && OPCION_TERMINADA.includes(p.estado))
        .reduce((a, p) => a + realizadoOpcion(p), 0);

    let plAbierto = 0;
    const detalles = [];

    for (const p of abiertas) {
        if (p.tipo_operacion === 'ACCIONES') {
            const compra = precioCompraAcciones(posiciones, p);
            const pl = (precioActual - compra) * MULTIPLICADOR * p.contratos;
            const costoBase = costoBaseCiclo(posiciones);
            plAbierto += pl;
            detalles.push({
                tipo: 'ACCIONES',
                contratos: p.contratos,
                precio_compra: compra,
                precio_actual: precioActual,
                costo_base_ajustado: costoBase === null ? null : r2(costoBase),
                ganancia_flotante: r2(pl),
            });
        } else {
            const { valor, fuente } = await valorOpcionActual(broker, p, precioActual);
            const pl = (p.prima_cobrada - valor) * MULTIPLICADOR * p.contratos;
            plAbierto += pl;
            // Regla del 50%: qué parte de la prima ya se ganó (100% = la opción ya no vale nada)
            const capturada = p.prima_cobrada > 0 ? (p.prima_cobrada - valor) / p.prima_cobrada : null;
            const pendiente = operacionPendiente(p);
            detalles.push({
                _id: String(p._id),
                tipo: p.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT VENDIDO' : 'CALL VENDIDA',
                strike: p.strike,
                prima_cobrada: p.prima_cobrada,
                valor_actual: r2(valor),
                fuente_valor: fuente,
                ganancia_flotante: r2(pl),
                ganancia_capturada_pct: capturada === null ? null : r2(capturada * 100),
                operacion_pendiente: pendiente ? pendiente.tipo : null,
                sugerencia: pendiente
                    ? `Tiene una orden de ${pendiente.tipo} pendiente: consulta GET /estrategias/wheel/${p._id}/seguimiento.`
                    : capturada !== null && capturada >= META_CIERRE
                        ? `Ya ganaste ${r2(capturada * 100)}% de la prima: considera cerrarla con POST /estrategias/wheel/${p._id}/cerrar `
                            + 'y liberar el capital para otra.'
                        : null,
            });
        }
    }

    const total = primasRealizadas + plAbierto;

    return {
        ciclo_id: id,
        ticker,
        precio_actual: precioActual,
        calculado_en: new Date().toISOString(),
        primas_realizadas: r2(primasRealizadas),
        pl_posiciones_abiertas: r2(plAbierto),
        pl_flotante_total: r2(total),
        mensaje: total >= 0 ? `Vas ganando $${total.toFixed(2)} en el ciclo.` : `Vas perdiendo $${Math.abs(total).toFixed(2)} en el ciclo.`,
        detalles,
        nota: 'pl_flotante_total = primas de opciones ya terminadas + P/L de lo que sigue abierto a precio de hoy.',
    };
};

// 9. OBTENER UNA POSICIÓN
// [explicación] GET /:id. Regresa una posición por su _id (400 si el id es inválido, 404 si no existe).
export const obtener = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);
    if (!doc) throw boom.notFound('Posición no encontrada.');
    return doc;
};

// 10. ELIMINAR UNA POSICIÓN que no tiene una orden viva en Alpaca (pruebas o registros que nunca se mandaron)
// [explicación] DELETE /:id. Borra una posición que no tiene orden viva en el broker (BORRADOR, ABIERTA simulada o CANCELADA).
// Las ACCIONES de un ciclo no se borran solas. Si era call, recalcula el costo base.
export const eliminar = async (id) => {
    const doc = await obtener(id);

    // ACCIONES sin ciclo (registros viejos): no hay ciclo que borrar, así que se permite borrarlas solas
    if (doc.tipo_operacion === 'ACCIONES' && presente(doc.ciclo_id)) {
        throw boom.conflict('Las ACCIONES no se borran solas: borra el ciclo completo con DELETE /estrategias/wheel/ciclos/{ciclo_id}.');
    }
    if (!['BORRADOR', 'ABIERTA', 'CANCELADA'].includes(doc.estado)) {
        throw boom.conflict(
            `Solo se puede borrar una posición en BORRADOR, ABIERTA o CANCELADA (estado: ${doc.estado}). ` +
            'Para limpiar un ciclo terminado usa DELETE /estrategias/wheel/ciclos/{ciclo_id}.'
        );
    }
    if (doc.broker?.orden_id && doc.estado !== 'CANCELADA') {
        throw boom.conflict(`Esta posición tiene la orden ${doc.broker.orden_id} en Alpaca: ciérrala allá primero.`);
    }

    await doc.deleteOne();
    // Si era una call, el costo base de las acciones ya no debe descontar su prima
    if (doc.tipo_operacion === 'COVERED_CALL') await actualizarCostoBaseAcciones(doc.ciclo_id);
    return doc;
};

// 11. ELIMINAR UN CICLO COMPLETO (para limpiar pruebas). No borra ciclos con algo vivo en Alpaca.
// [explicación] DELETE /ciclos/:ciclo_id. Borra todas las posiciones de un ciclo (para limpiar pruebas). No deja si algo sigue abierto en el broker.
export const eliminarCiclo = async (ciclo_id) => {
    const id = String(ciclo_id ?? '').trim();
    if (!id) throw boom.badRequest('ciclo_id es obligatorio.');

    const posiciones = await Posicion.find({ ciclo_id: id });
    if (posiciones.length === 0) throw boom.notFound('No se encontró el ciclo.');

    const conBroker = posiciones.some((p) => p.broker?.orden_id);
    const vivas = posiciones.filter((p) => ['ENVIADA', 'ABIERTA'].includes(p.estado));
    if (conBroker && vivas.length) {
        throw boom.conflict(
            `El ciclo se operó en Alpaca y tiene ${vivas.length} posición(es) abiertas ` +
            `(${vivas.map((p) => String(p._id)).join(', ')}): ciérralas allá primero.`
        );
    }

    const { deletedCount } = await Posicion.deleteMany({ ciclo_id: id });
    return { ciclo_id: id, eliminadas: deletedCount };
};

// Símbolo OCC de una opción guardada (el que se mandó a Alpaca o el que le corresponde)
// [explicación] Símbolo OCC de la opción (ej. AAPL261218P00340000): el guardado o el que se arma con ticker, fecha, tipo y strike.
const simboloDe = (p) => p.simbolo_occ || construirOCC({
    ticker: p.ticker,
    fecha_vencimiento: p.fecha_vencimiento,
    tipo: p.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL',
    strike: p.strike,
});

// Cantidad con signo de una posición de Alpaca (corto = negativo)
// [explicación] Cantidad con signo de una posición del broker: corta (vendida) = negativa, larga = positiva.
const cantidadAlpaca = (p) => {
    const q = Math.abs(Number(p.qty) || 0);
    return String(p.side).toLowerCase() === 'short' ? -q : q;
};

// Qué hacer con una posición de la API que no cuadra con Alpaca
// [explicación] Texto con qué hacer cuando una posición de la API no cuadra con el broker (ejecutar, seguimiento, ASIGNAR, EXPIRAR o EJERCER).
const sugerenciaPara = (p, accionesEnAlpaca) => {
    const id = String(p._id);
    const ruta = `/estrategias/wheel/${id}`;
    if (!p.broker?.orden_id && p.tipo_operacion !== 'ACCIONES') {
        return `Solo existe en la API (nunca se mandó a Alpaca): mándala con POST ${ruta}/ejecutar o bórrala con DELETE ${ruta}.`;
    }
    if (p.estado === 'ENVIADA') return `La orden sigue pendiente: corre GET ${ruta}/seguimiento.`;
    if (p.tipo_operacion === 'ACCIONES') {
        return 'Las acciones del ciclo no están completas en Alpaca: si te ejercieron la call, avanza la call con {"accion":"EJERCER"}.';
    }

    const vencida = new Date(p.fecha_vencimiento).getTime() <= Date.now();
    const cubre = accionesEnAlpaca >= p.contratos * MULTIPLICADOR;

    if (p.tipo_operacion === 'CASH_SECURED_PUT') {
        if (cubre) return `Parece asignado: PUT ${ruta}/avanzar con {"accion":"ASIGNAR"}.`;
        if (vencida) return `Venció sin asignación: PUT ${ruta}/avanzar con {"accion":"EXPIRAR"}.`;
        return 'Ya no está en Alpaca y aún no vence: revisa si la cerraste desde el panel.';
    }
    if (!cubre) return `Parece ejercida: PUT ${ruta}/avanzar con {"accion":"EJERCER"}.`;
    if (vencida) return `Venció sin ejercerse: PUT ${ruta}/avanzar con {"accion":"EXPIRAR"}.`;
    return 'Ya no está en Alpaca y aún no vence: revisa si la cerraste desde el panel.';
};

// 12. SINCRONIZAR CON ALPACA (solo lectura: compara posiciones y sugiere qué hacer; no cambia nada)
// Solo se compara contra Alpaca lo que SÍ se mandó al broker: opciones con orden_id y acciones de ciclos
// cuyo put se mandó. Lo que se registró solo en la API (pruebas, simulaciones) va aparte en solo_en_api.
// [explicación] GET /sincronizar. Compara (solo lectura) lo que dice Mongo contra las posiciones reales del broker: coinciden,
// diferencias (con sugerencia), solo_en_alpaca y solo_en_api. No cambia nada.
export const sincronizar = async () => {
    const broker = getBroker('alpaca');
    const [enAlpaca, todasEnApi] = await Promise.all([
        broker.obtenerPosiciones(),
        Posicion.find({ estado: { $in: ['ENVIADA', 'ABIERTA'] } }).sort({ createdAt: 1 }),
    ]);

    // Solo se compara contra el broker de la petición (x-broker): lo mandado a OTRO broker no se mezcla
    const filtro = filtroBroker();
    const ciclosOtroBroker = new Set(await Posicion.distinct('ciclo_id', {
        'broker.orden_id': { $exists: true, $ne: null }, 'broker.nombre': { $nin: filtro['broker.nombre'].$in },
    }));
    const enApi = todasEnApi.filter((p) => (p.tipo_operacion === 'ACCIONES'
        ? !ciclosOtroBroker.has(p.ciclo_id)
        : !(p.broker?.orden_id && !esDelBroker(p))));

    // Ciclos que tienen alguna opción mandada a este broker: sus ACCIONES sí deben existir en el broker
    const ciclosAcciones = [...new Set(enApi.filter((p) => p.tipo_operacion === 'ACCIONES').map((p) => p.ciclo_id).filter(Boolean))];
    const ciclosEnBroker = new Set(ciclosAcciones.length
        ? await Posicion.distinct('ciclo_id', { ciclo_id: { $in: ciclosAcciones }, 'broker.orden_id': { $exists: true, $ne: null }, ...filtro })
        : []);
    const seMando = (p) => (p.tipo_operacion === 'ACCIONES' ? ciclosEnBroker.has(p.ciclo_id) : Boolean(p.broker?.orden_id));

    const alpaca = new Map();
    const accionesPorTicker = {};
    for (const p of enAlpaca ?? []) {
        const simbolo = String(p.symbol).toUpperCase();
        alpaca.set(simbolo, p);
        if (p.asset_class === 'us_equity') accionesPorTicker[simbolo] = cantidadAlpaca(p);
    }

    const resumenPosicion = (p) => ({
        _id: String(p._id),
        ciclo_id: p.ciclo_id,
        tipo_operacion: p.tipo_operacion,
        estado: p.estado,
        contratos: p.contratos,
        orden_id: p.broker?.orden_id ?? null,
    });

    // Lo que la API espera ver en Alpaca: puts/calls vendidos en negativo, acciones en positivo
    const esperado = new Map();
    const soloEnApi = [];
    for (const p of enApi) {
        if (!seMando(p)) {
            soloEnApi.push({
                ...resumenPosicion(p),
                ticker: p.ticker,
                strike: p.strike ?? null,
                sugerencia: p.tipo_operacion !== 'ACCIONES'
                    ? sugerenciaPara(p, accionesPorTicker[p.ticker] ?? 0)
                    : presente(p.ciclo_id)
                        ? `Acciones de un ciclo simulado (su put nunca se mandó a Alpaca): si era prueba, borra el ciclo con DELETE /estrategias/wheel/ciclos/${p.ciclo_id}.`
                        : `Acciones viejas sin ciclo: si era prueba, bórralas con DELETE /estrategias/wheel/${p._id}.`,
            });
            continue;
        }
        let simbolo;
        try {
            simbolo = p.tipo_operacion === 'ACCIONES' ? p.ticker : simboloDe(p);
        } catch {
            continue;
        }
        const cantidad = p.tipo_operacion === 'ACCIONES' ? p.contratos * MULTIPLICADOR : -p.contratos;
        const e = esperado.get(simbolo) ?? { cantidad: 0, posiciones: [] };
        e.cantidad += cantidad;
        e.posiciones.push(p);
        esperado.set(simbolo, e);
    }

    const coinciden = [];
    const diferencias = [];
    for (const [simbolo, e] of esperado) {
        const a = alpaca.get(simbolo);
        const enBroker = a ? cantidadAlpaca(a) : 0;
        if (enBroker === e.cantidad) {
            coinciden.push({ simbolo, cantidad: enBroker, posiciones: e.posiciones.map(resumenPosicion) });
            continue;
        }
        diferencias.push({
            simbolo,
            cantidad_api: e.cantidad,
            cantidad_alpaca: enBroker,
            posiciones: e.posiciones.map((p) => ({
                ...resumenPosicion(p),
                sugerencia: sugerenciaPara(p, accionesPorTicker[p.ticker] ?? 0),
            })),
        });
    }

    // Lo que hay en Alpaca y ninguna posición mandada desde la API explica (o lo explica solo en parte)
    const soloEnAlpaca = [...alpaca.entries()]
        .filter(([simbolo]) => !esperado.has(simbolo))
        .map(([simbolo, a]) => ({
            simbolo,
            clase: a.asset_class,
            cantidad: cantidadAlpaca(a),
            precio_entrada: Number(a.avg_entry_price),
            pl_no_realizado: Number(a.unrealized_pl),
            sugerencia: 'Está en Alpaca pero no se mandó desde la API (se operó desde el panel u otro endpoint). '
                + 'Si es de The Wheel, regístrala con POST /estrategias/wheel.',
        }));

    return {
        calculado_en: new Date().toISOString(),
        resumen: {
            coinciden: coinciden.length,
            diferencias: diferencias.length,
            solo_en_alpaca: soloEnAlpaca.length,
            solo_en_api: soloEnApi.length,
        },
        coinciden,
        diferencias,
        solo_en_alpaca: soloEnAlpaca,
        solo_en_api: soloEnApi,
        nota: 'Solo compara: no cambia nada ni en MongoDB ni en Alpaca. Se comparan solo las posiciones que se mandaron '
            + 'a Alpaca; las que solo existen en la API (pruebas o simulaciones) van en solo_en_api. Las sugerencias las aplicas tú.',
    };
};

// ---------- Cerrar antes del vencimiento y rolar ----------

// [explicación] Versión corta de una operación de cerrar/rolar para las respuestas (tipo, estado, orden, precios).
const resumenOperacion = (o) => ({
    tipo: o.tipo,
    estado: o.estado,
    orden_id: o.orden_id ?? null,
    estado_orden: o.estado_orden ?? null,
    precio_limite: o.precio_limite ?? null,
    precio_ejecucion: o.precio_ejecucion ?? null,
    nuevo: o.tipo === 'ROLAR' ? o.nuevo : undefined,
    nueva_posicion_id: o.nueva_posicion_id ?? undefined,
});

// Guarda varios documentos juntos: o se guardan todos o ninguno (al rolar: la opción vieja y la nueva)
// [explicación] Guarda varios documentos en UNA transacción: o se guardan todos o ninguno (al rolar: la opción vieja y la nueva).
const guardarJuntos = async (...docs) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        for (const d of docs) await d.save({ session });
        await session.commitTransaction();
    } catch (error) {
        await session.abortTransaction();
        throw error.isBoom ? error : boom.internal(error);
    } finally {
        session.endSession();
    }
};

// La opción se recompró a `precio` por acción: deja de estar abierta y su ganancia es prima − precio
// [explicación] Marca la opción como RECOMPRADA al precio dado (su ganancia queda en prima − recompra) y pone la fecha de cierre.
const marcarRecomprada = (doc, precio, ahora = new Date()) => {
    doc.estado = 'RECOMPRADA';
    doc.prima_recompra = r2(precio);
    doc.fecha_cierre = ahora;
};

// Al rolar: la opción vieja queda RECOMPRADA y se arma (sin guardar) la nueva posición ABIERTA del mismo ciclo
// [explicación] Al rolar: marca la opción vieja RECOMPRADA y arma (sin guardar) la nueva posición ABIERTA en el mismo ciclo.
const armarRol = (doc, { recompra, strike, fecha_vencimiento, simbolo_occ, prima, broker = null, ahora = new Date() }) => {
    marcarRecomprada(doc, recompra, ahora);
    const esPut = doc.tipo_operacion === 'CASH_SECURED_PUT';
    return new Posicion({
        ticker: doc.ticker,
        tipo_operacion: doc.tipo_operacion,
        estado: 'ABIERTA',
        strike,
        fecha_vencimiento,
        prima_cobrada: r2(prima),
        contratos: doc.contratos,
        fecha_apertura: ahora,
        ciclo_id: doc.ciclo_id,
        primas_totales: r2(prima * MULTIPLICADOR * doc.contratos),
        simbolo_occ,
        estrategia_id: doc.estrategia_id ?? null,
        // Put: punto de equilibrio con todo lo que ha dejado el ciclo (prima nueva + lo que quedó del put rolado)
        costo_base_ajustado: esPut ? r2(strike - prima - primaNeta(doc)) : null,
        ...(broker ? { broker } : {}),
    });
};

// Aplica una operación cuya orden ya se llenó. Regresa la nueva posición (solo ROLAR) sin guardar.
// [explicación] Aplica una orden de CERRAR o ROLAR que ya se llenó: toma los precios reales de la orden y actualiza la posición
// (y arma la nueva si es rol). Regresa la nueva posición o null.
const aplicarOperacion = (doc, op, orden, ahora = new Date()) => {
    op.estado = 'APLICADA';
    op.aplicada_en = ahora;
    op.actualizada_en = ahora;
    op.estado_orden = String(orden?.status ?? 'filled').toUpperCase();

    if (op.tipo === 'CERRAR') {
        const precio = Number(orden?.filled_avg_price);
        op.precio_ejecucion = precio > 0 ? precio : op.precio_limite;
        marcarRecomprada(doc, op.precio_ejecucion, ahora);
        return null;
    }

    // ROLAR: el precio de cada pata viene en orden.legs; si Alpaca no lo trae se usan los mid de cuando se mandó
    const piernas = orden?.legs ?? [];
    const precioPata = (simbolo) => Number(piernas.find((l) => String(l.symbol).toUpperCase() === simbolo)?.filled_avg_price);
    const recompra = precioPata(doc.simbolo_occ) > 0 ? precioPata(doc.simbolo_occ) : op.recompra_estimada;
    const prima = precioPata(op.nuevo.simbolo_occ) > 0 ? precioPata(op.nuevo.simbolo_occ) : op.nuevo.prima_estimada;
    op.precio_ejecucion = Number.isFinite(Number(orden?.filled_avg_price)) ? Number(orden.filled_avg_price) : null;

    const nueva = armarRol(doc, {
        recompra,
        strike: op.nuevo.strike,
        fecha_vencimiento: op.nuevo.fecha_vencimiento,
        simbolo_occ: op.nuevo.simbolo_occ,
        prima,
        ahora,
        broker: {
            nombre: doc.broker?.nombre ?? 'ALPACA', // la nueva posición del rol queda en el mismo broker
            orden_id: op.orden_id,
            estado_orden: 'FILLED',
            precio_ejecucion: r2(prima),
            enviada_en: op.enviada_en,
            client_order_id: op.client_order_id,
        },
    });
    op.nueva_posicion_id = String(nueva._id);
    return nueva;
};

// Guarda lo que cambió al aplicar (o no) una operación y recalcula el costo base si era una call
// [explicación] Guarda los cambios de cerrar/rolar (con transacción si hay posición nueva) y recalcula el costo base si era call.
const guardarOperacion = async (doc, nueva) => {
    if (nueva) await guardarJuntos(nueva, doc);
    else await doc.save();
    if (doc.tipo_operacion === 'COVERED_CALL' && doc.estado !== 'ABIERTA') await actualizarCostoBaseAcciones(doc.ciclo_id);
};

// Consulta en Alpaca la orden de una operación PENDIENTE: llena → se aplica; cancelada/rechazada/expirada → CANCELADA
// [explicación] Consulta en el broker la orden pendiente de cerrar/rolar: llena → se aplica; cancelada/rechazada/expirada → CANCELADA.
const revisarOperacion = async (doc, op) => {
    const orden = await getBrokerDeOrden(doc.broker?.nombre).consultarOrden(op.orden_id);
    const estadoAlpaca = String(orden?.status ?? '').toLowerCase();
    const llenado = Number(orden?.filled_qty ?? 0);
    const ahora = new Date();
    op.estado_orden = estadoAlpaca.toUpperCase();
    op.actualizada_en = ahora;

    let nueva = null;
    let aviso = null;
    if (estadoAlpaca === 'filled') {
        nueva = aplicarOperacion(doc, op, orden, ahora);
    } else if (ORDEN_MUERTA.includes(estadoAlpaca)) {
        op.estado = 'CANCELADA';
        if (llenado > 0) {
            aviso = `Alpaca llenó ${llenado} de ${doc.contratos} contrato(s) antes de cancelar la orden: `
                + 'la API no registra llenados parciales de esta operación; revisa la posición en Alpaca con /sincronizar.';
        }
    }
    await guardarOperacion(doc, nueva);

    return {
        estado: doc.estado,
        operacion: resumenOperacion(op),
        ...(nueva ? { nueva_posicion: nueva } : {}),
        ...(aviso ? { aviso } : {}),
        orden_alpaca: orden,
    };
};

// Revisa que la opción se pueda cerrar o rolar
// [explicación] Carga la posición y valida que se pueda cerrar o rolar: que sea opción, que esté ABIERTA y sin otra orden pendiente.
const cargarParaOperar = async (id, verbo) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);
    if (!doc) throw boom.notFound('Posición no encontrada.');
    if (!esOpcion(doc)) throw boom.badRequest(`Las ACCIONES no se pueden ${verbo}: solo el put o la call vendidos.`);
    if (doc.estado !== 'ABIERTA') throw boom.conflict(`Solo se puede ${verbo} una opción ABIERTA (estado actual: ${doc.estado}).`);
    const pendiente = operacionPendiente(doc);
    if (pendiente) {
        throw boom.conflict(
            `Ya hay una orden de ${pendiente.tipo} pendiente (${pendiente.orden_id}). `
            + `Consulta GET /estrategias/wheel/${doc._id}/seguimiento hasta que se llene o se cancele.`
        );
    }
    return doc;
};

// Precio límite de una RECOMPRA: número, "MID" (por defecto, nunca arriba del ask) o "ASK" (se llena casi seguro)
// [explicación] Precio límite de la RECOMPRA: el número que mandes, "MID" (por defecto, nunca arriba del ask) o "ASK".
const resolverLimiteCompra = (doc, body, cot) => {
    const pedido = body?.precio_limite;
    if (presente(pedido) && Number.isFinite(Number(pedido))) {
        const n = Number(pedido);
        if (!(n > 0)) throw boom.badRequest('precio_limite debe ser mayor a 0.');
        return { limite: r2(n), origen: 'PRECIO_LIMITE' };
    }
    const modo = presente(pedido) ? String(pedido).trim().toUpperCase() : 'MID';
    if (!['MID', 'ASK'].includes(modo)) throw boom.badRequest('precio_limite debe ser un número, "MID" o "ASK".');
    if (!cot) {
        throw boom.badData(
            `Alpaca no tiene cotización de ${doc.ticker} ${doc.strike} ahora (¿mercado cerrado?): manda precio_limite con un número.`
        );
    }
    const limite = modo === 'ASK' ? r2(cot.ask) : Math.min(redondearTick(cot.mid), r2(cot.ask));
    return { limite, origen: `${modo} de Alpaca (bid ${cot.bid}, ask ${cot.ask})` };
};

const sinPendientes = { operaciones: { $not: { $elemMatch: { estado: 'PENDIENTE' } } } };

// 13. CERRAR ANTES DEL VENCIMIENTO (recomprar la opción vendida: buy_to_close)
// body opcional: { precio_limite: número | "MID" | "ASK" }. En una posición simulada (sin orden en Alpaca) se
// registra directo con el precio_limite que mandes.
// [explicación] POST /:id/cerrar. Recompra la opción antes de vencer (buy to close), útil con la regla del 50%. En simulación lo registra
// directo; con broker manda la orden y la posición queda ABIERTA hasta que /seguimiento vea que se llenó.
export const cerrar = async (id, body = {}) => {
    const doc = await cargarParaOperar(id, 'cerrar');

    if (!doc.broker?.orden_id) {
        const precio = Number(body?.precio_limite);
        if (!presente(body?.precio_limite) || !Number.isFinite(precio) || precio < 0) {
            throw boom.badRequest('Esta posición es simulada (no está en Alpaca): manda precio_limite con lo que pagarías por recomprarla.');
        }
        marcarRecomprada(doc, precio);
        await guardarOperacion(doc, null);
        return {
            estado: doc.estado,
            simulacion: true,
            ganancia_realizada: r2(realizadoOpcion(doc)),
            mensaje: `Recompra simulada a $${r2(precio)}: te quedas con $${r2(realizadoOpcion(doc))} de la prima.`,
        };
    }

    const broker = getBrokerDeOrden(doc.broker?.nombre); // se cierra en el broker donde se abrió
    const simbolo = simboloDe(doc);
    const cot = await cotizacion(broker, doc, simbolo);
    const { limite, origen } = resolverLimiteCompra(doc, body, cot);

    await apartar(doc, sinPendientes);
    try {
        const clientOrderId = `wheel-${doc._id}-cerrar-${(doc.operaciones?.length ?? 0) + 1}`;
        const resp = await enviarSinDuplicar(broker, {
            symbol: simbolo,
            qty: String(doc.contratos),
            side: 'buy',
            type: 'limit',
            limit_price: limite.toFixed(2),
            time_in_force: 'day',
            position_intent: 'buy_to_close',
            client_order_id: clientOrderId,
        });

        doc.operaciones.push({
            tipo: 'CERRAR',
            orden_id: resp.id,
            client_order_id: clientOrderId,
            estado_orden: String(resp.status ?? '').toUpperCase(),
            precio_limite: limite,
            recompra_estimada: cot ? r2(cot.mid) : null,
        });
        const op = doc.operaciones[doc.operaciones.length - 1];
        if (String(resp.status ?? '').toLowerCase() === 'filled') aplicarOperacion(doc, op, resp);
        await guardarOperacion(doc, null);

        const ganancia = (doc.prima_cobrada - limite) * MULTIPLICADOR * doc.contratos;
        return {
            estado: doc.estado,
            operacion: resumenOperacion(op),
            origen_precio: origen,
            ganancia_si_se_llena: r2(ganancia),
            mensaje: op.estado === 'APLICADA'
                ? 'La recompra se llenó: la opción quedó RECOMPRADA.'
                : 'Orden de recompra enviada. La posición sigue ABIERTA hasta que se llene: consulta /seguimiento.',
        };
    } finally {
        await liberar(doc._id);
    }
};

// Contratos de la cadena con precio y delta (para escoger el nuevo al rolar)
// [explicación] De la cadena del broker saca los contratos de un tipo (PUT/CALL) con bid/ask válidos, mid y delta.
const leerContratos = (crudo, tipo) => {
    const salida = [];
    for (const [occ, snap] of Object.entries(crudo?.snapshots ?? {})) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        if (meta.tipo !== tipo) continue;
        const bid = Number(snap?.latestQuote?.bp);
        const ask = Number(snap?.latestQuote?.ap);
        if (!(bid > 0) || !(ask >= bid)) continue;
        salida.push({
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid,
            ask,
            mid: (bid + ask) / 2,
            delta: Number.isFinite(Number(snap?.greeks?.delta)) ? Math.abs(Number(snap.greeks.delta)) : null,
        });
    }
    return salida;
};

// [explicación] Fecha en formato AAAA-MM-DD.
const fechaISO = (d) => new Date(d).toISOString().slice(0, 10);
// [explicación] Días que faltan para una fecha (puede tener decimales).
const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;

// 14. ROLAR (recomprar la opción actual y vender otra más lejana en UNA sola orden mleg)
// Put: mismo strike o más abajo y fuera del dinero ("roll down and out"): el colateral no sube.
// Call: strike ≥ costo base y fuera del dinero, para no vender las acciones con pérdida.
// Por defecto escoge delta ≈ 0.30 a 30-45 días; con { strike, fecha_vencimiento } usa ese contrato.
// Solo rola si deja crédito, salvo que mandes permitir_debito: true.
// Simulación (sin orden en Alpaca): manda { strike, fecha_vencimiento, prima_nueva, precio_recompra }.
// [explicación] POST /:id/rolar. Recompra la opción actual y vende otra más lejana en UNA orden de 2 patas (mleg). Reglas: vence después;
// put con strike ≤ actual y fuera del dinero; call con strike ≥ costo base y fuera del dinero; delta ≈ 0.30 a 30-45 días;
// solo con crédito salvo permitir_debito. En simulación se manda todo a mano.
export const rolar = async (id, body = {}) => {
    const doc = await cargarParaOperar(id, 'rolar');
    const esPut = doc.tipo_operacion === 'CASH_SECURED_PUT';
    const tipo = esPut ? 'PUT' : 'CALL';
    const vencActual = new Date(doc.fecha_vencimiento).getTime();

    let costoBase = null;
    if (!esPut) costoBase = costoBaseCiclo(await Posicion.find({ ciclo_id: doc.ciclo_id }));

    // Reglas del contrato nuevo (las mismas en simulación y en Alpaca)
    const validarNuevo = (c, spot) => {
        if (!(new Date(c.fecha_vencimiento).getTime() > vencActual)) return 'debe vencer después de la opción actual';
        if (esPut && c.strike > doc.strike) return `el put nuevo no puede tener un strike mayor que el actual (${doc.strike}): subiría el colateral`;
        if (esPut && spot != null && !(c.strike < spot)) return 'el put nuevo debe estar fuera del dinero (strike menor que el precio)';
        if (!esPut && costoBase != null && c.strike < costoBase) return `el strike de la call debe ser ≥ costo base (${r2(costoBase)})`;
        if (!esPut && spot != null && !(c.strike > spot)) return 'la call nueva debe estar fuera del dinero (strike mayor que el precio)';
        return null;
    };

    if (!doc.broker?.orden_id) {
        const strike = Number(body?.strike);
        const recompra = Number(body?.precio_recompra);
        const prima = Number(body?.prima_nueva);
        const fecha = new Date(body?.fecha_vencimiento);
        if (!(strike > 0) || !(prima >= 0) || !(recompra >= 0) || Number.isNaN(fecha.getTime())
            || !presente(body?.precio_recompra) || !presente(body?.prima_nueva)) {
            throw boom.badRequest(
                'Esta posición es simulada (no está en Alpaca): manda strike, fecha_vencimiento, prima_nueva y precio_recompra.'
            );
        }
        const motivo = validarNuevo({ strike, fecha_vencimiento: fecha }, null);
        if (motivo) throw boom.badData(`No se puede rolar: ${motivo}.`);
        const nueva = armarRol(doc, {
            recompra,
            strike,
            fecha_vencimiento: fecha,
            simbolo_occ: construirOCC({ ticker: doc.ticker, fecha_vencimiento: fecha, tipo, strike }),
            prima,
        });
        await guardarOperacion(doc, nueva);
        return {
            estado: doc.estado,
            simulacion: true,
            credito_neto: r2((prima - recompra) * MULTIPLICADOR * doc.contratos),
            nueva_posicion: nueva,
            mensaje: `Rol simulado: recompraste a $${r2(recompra)} y vendiste ${tipo} ${strike} a $${r2(prima)}.`,
        };
    }

    const broker = getBrokerDeOrden(doc.broker?.nombre); // se rola en el broker donde se abrió
    const spots = await broker.obtenerSpot([doc.ticker]);
    const spot = Number(spots?.[doc.ticker]);
    if (!(spot > 0)) throw boom.badGateway(`No se pudo obtener el precio actual de ${doc.ticker}.`);

    const simboloActual = simboloDe(doc);
    const cotActual = await cotizacion(broker, doc, simboloActual);
    if (!cotActual) throw boom.badData(`Alpaca no tiene cotización de la opción actual (${simboloActual}) ahora (¿mercado cerrado?).`);

    // Ventana: 30-45 días desde hoy, y siempre después del vencimiento actual
    const desde = Math.max(Date.now() + ROL_VENTANA.desde * MS_POR_DIA, vencActual + MS_POR_DIA);
    const hasta = Math.max(Date.now() + ROL_VENTANA.hasta * MS_POR_DIA, desde + 15 * MS_POR_DIA);
    const crudo = await broker.obtenerCadena(doc.ticker, {
        vencimiento_desde: fechaISO(desde),
        vencimiento_hasta: fechaISO(hasta),
        tipo,
    });
    const contratos = leerContratos(crudo, tipo).filter((c) => !validarNuevo(c, spot));

    let elegido;
    if (presente(body?.strike) || presente(body?.fecha_vencimiento)) {
        const fechaPedida = presente(body?.fecha_vencimiento) ? fechaISO(body.fecha_vencimiento) : null;
        elegido = contratos.find((c) => c.strike === Number(body.strike) && (!fechaPedida || c.fecha_vencimiento === fechaPedida));
        if (!elegido) {
            throw boom.badData(
                `No hay un ${tipo} ${body.strike} ${fechaPedida ?? ''} con precio que cumpla las reglas del rol `
                + `(vence después del actual${esPut ? ', strike ≤ actual y fuera del dinero' : ', strike ≥ costo base y fuera del dinero'}).`
            );
        }
    } else {
        [elegido] = contratos
            .filter((c) => c.delta != null && c.delta >= ROL_DELTA.min && c.delta <= ROL_DELTA.max)
            .filter((c) => (c.ask - c.bid) / c.mid <= ROL_SPREAD_MAX)
            .sort((a, b) => (Math.abs(a.delta - ROL_DELTA.objetivo) - Math.abs(b.delta - ROL_DELTA.objetivo))
                || (Math.abs(diasHasta(a.fecha_vencimiento) - ROL_VENTANA.objetivo) - Math.abs(diasHasta(b.fecha_vencimiento) - ROL_VENTANA.objetivo)));
        if (!elegido) {
            throw boom.badData(
                `No hay un ${tipo} con delta ${ROL_DELTA.min}-${ROL_DELTA.max}, spread aceptable y que cumpla las reglas del rol `
                + 'en la cadena de Alpaca. Manda strike y fecha_vencimiento para escoger uno a mano.'
            );
        }
    }

    const credito = elegido.mid - cotActual.mid; // por acción; positivo = te pagan por rolar
    if (!(credito > 0) && body?.permitir_debito !== true) {
        throw boom.badData(
            `Rolar a ${tipo} ${elegido.strike} (${elegido.fecha_vencimiento}) costaría $${r2(-credito)} por acción (débito). `
            + 'Normalmente solo se rola si deja crédito; manda "permitir_debito": true si de todos modos quieres hacerlo.'
        );
    }
    // Alpaca mleg: limit_price positivo = débito, negativo = crédito
    const limite = r2(cotActual.mid - elegido.mid);

    await apartar(doc, sinPendientes);
    try {
        const clientOrderId = `wheel-${doc._id}-rolar-${(doc.operaciones?.length ?? 0) + 1}`;
        const resp = await enviarSinDuplicar(broker, {
            order_class: 'mleg',
            qty: String(doc.contratos),
            type: 'limit',
            limit_price: limite.toFixed(2),
            time_in_force: 'day',
            client_order_id: clientOrderId,
            legs: [
                { symbol: simboloActual, ratio_qty: '1', side: 'buy', position_intent: 'buy_to_close' },
                { symbol: elegido.occ, ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
            ],
        });

        doc.operaciones.push({
            tipo: 'ROLAR',
            orden_id: resp.id,
            client_order_id: clientOrderId,
            estado_orden: String(resp.status ?? '').toUpperCase(),
            precio_limite: limite,
            recompra_estimada: r2(cotActual.mid),
            nuevo: {
                strike: elegido.strike,
                fecha_vencimiento: new Date(elegido.fecha_vencimiento),
                simbolo_occ: elegido.occ,
                prima_estimada: r2(elegido.mid),
            },
        });
        const op = doc.operaciones[doc.operaciones.length - 1];
        const nueva = String(resp.status ?? '').toLowerCase() === 'filled' ? aplicarOperacion(doc, op, resp) : null;
        await guardarOperacion(doc, nueva);

        return {
            estado: doc.estado,
            operacion: resumenOperacion(op),
            credito_estimado: r2(credito * MULTIPLICADOR * doc.contratos),
            ...(nueva ? { nueva_posicion: nueva } : {}),
            mensaje: op.estado === 'APLICADA'
                ? `Rol llenado: la opción vieja quedó RECOMPRADA y se abrió ${tipo} ${elegido.strike} (${elegido.fecha_vencimiento}).`
                : `Orden del rol enviada (${tipo} ${elegido.strike}, ${elegido.fecha_vencimiento}). La posición no cambia hasta `
                    + 'que se llene: consulta /seguimiento.',
        };
    } finally {
        await liberar(doc._id);
    }
};

// 15. DETECTAR ASIGNACIONES Y EXPIRACIONES en las actividades de Alpaca (OPASN = asignación, OPEXP = expiración)
// aplicar = false → solo dice qué encontró (no cambia nada). aplicar = true → corre /avanzar en cada una.
// [explicación] GET/POST /detectar. Lee en el broker las actividades OPASN (asignación) y OPEXP (expiración) de tus opciones abiertas.
// GET solo dice qué encontró; POST (aplicar=true) corre avanzar() en cada una.
export const detectarEventos = async ({ aplicar = false } = {}) => {
    const abiertas = await Posicion.find({
        estado: 'ABIERTA',
        tipo_operacion: { $in: TIPOS_OPCION },
        'broker.orden_id': { $exists: true, $ne: null },
        ...filtroBroker(), // solo las mandadas al broker de la petición
    });
    const base = { aplicado: aplicar, calculado_en: new Date().toISOString() };
    if (abiertas.length === 0) return { ...base, eventos: [], sin_evento: [], nota: 'No hay opciones abiertas que se hayan mandado a Alpaca.' };

    const desde = new Date(Math.min(...abiertas.map((p) => new Date(p.fecha_apertura ?? p.createdAt ?? Date.now()).getTime())));
    const actividades = await getBroker('alpaca').obtenerActividades({ tipos: ['OPASN', 'OPEXP'], desde });

    // La más reciente por símbolo (vienen de la más nueva a la más vieja)
    const porSimbolo = new Map();
    for (const a of actividades ?? []) {
        const simbolo = String(a.symbol ?? '').toUpperCase();
        if (simbolo && !porSimbolo.has(simbolo)) porSimbolo.set(simbolo, a);
    }

    const eventos = [];
    const sinEvento = [];
    for (const p of abiertas) {
        let simbolo;
        try { simbolo = simboloDe(p); } catch { continue; }
        const a = porSimbolo.get(simbolo);
        const vencida = new Date(p.fecha_vencimiento).getTime() <= Date.now();
        if (!a) {
            sinEvento.push({
                _id: String(p._id),
                simbolo,
                fecha_vencimiento: fechaISO(p.fecha_vencimiento),
                nota: vencida
                    ? 'Ya venció y Alpaca todavía no reporta asignación ni expiración (suele aparecer la mañana siguiente).'
                    : 'Sin eventos: sigue abierta.',
            });
            continue;
        }
        const accion = a.activity_type === 'OPEXP' ? 'EXPIRAR' : (p.tipo_operacion === 'CASH_SECURED_PUT' ? 'ASIGNAR' : 'EJERCER');
        const evento = {
            _id: String(p._id),
            ciclo_id: p.ciclo_id,
            simbolo,
            evento: a.activity_type === 'OPEXP' ? 'EXPIRACION' : 'ASIGNACION',
            fecha: a.date ?? null,
            accion,
        };
        if (aplicar) {
            try {
                const r = await avanzar(String(p._id), { accion });
                evento.aplicado = true;
                evento.mensaje = r.mensaje;
            } catch (error) {
                evento.aplicado = false;
                evento.error = error.output?.payload?.message ?? error.message;
            }
        }
        eventos.push(evento);
    }

    return {
        ...base,
        eventos,
        sin_evento: sinEvento,
        nota: aplicar
            ? 'Se aplicó /avanzar a cada evento encontrado (ver "aplicado" en cada uno).'
            : 'Vista previa: no se cambió nada. Para aplicarlo usa POST /estrategias/wheel/detectar.',
    };
};
