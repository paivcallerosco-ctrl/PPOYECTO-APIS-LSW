import boom from '@hapi/boom';
import mongoose from 'mongoose';
import Posicion from '../models/Posicion.js';
import { griegas } from '../quant/valuar.js';
import { validarObjectId, validarReferencias } from './referencias.service.js';
import { getBroker } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
const MULTIPLICADOR = 100; // 1 contrato = 100 acciones
const TIPOS_OPCION = ['CASH_SECURED_PUT', 'COVERED_CALL'];
const TASA_POR_DEFECTO = 0.05;
const VOL_POR_DEFECTO = 0.30;

// La prima ya se cobró (la orden se llenó o se registró como hecha)
const PRIMA_COBRADA = ['ABIERTA', 'ASIGNADA', 'EXPIRADA', 'CERRADA'];
// La opción ya terminó: su prima es ganancia realizada
const OPCION_TERMINADA = ['ASIGNADA', 'EXPIRADA', 'CERRADA'];
// Estado de la orden en Alpaca → estado de la posición
const ESTADO_POR_ORDEN = { filled: 'ABIERTA', canceled: 'CANCELADA', expired: 'CANCELADA', rejected: 'CANCELADA' };

// Paginación de los listados
const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAX = 200;

const r2 = (x) => Number(Number(x).toFixed(2));
const presente = (v) => v !== undefined && v !== null && v !== '';

const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};

// Número opcional dentro de un rango; si no viene se usa el valor por defecto.
const numeroEnRango = (valor, nombre, { min, max, porDefecto, minIncluido = false }) => {
    if (!presente(valor)) return porDefecto;
    const n = Number(valor);
    const arriba = minIncluido ? n >= min : n > min;
    if (!Number.isFinite(n) || !arriba || n > max) {
        throw boom.badRequest(`${nombre} debe ser un número ${minIncluido ? 'mayor o igual a' : 'mayor que'} ${min} y hasta ${max}.`);
    }
    return n;
};

const esOpcion = (p) => p.tipo_operacion !== 'ACCIONES';
const primaTotal = (p) => (Number(p.prima_cobrada) || 0) * MULTIPLICADOR * (Number(p.contratos) || 0);
const putAsignadoDe = (posiciones) =>
    posiciones.find((p) => p.tipo_operacion === 'CASH_SECURED_PUT' && p.estado === 'ASIGNADA');

// Costo base por acción del ciclo (CLAUDE.md): K del put asignado − Σ primas cobradas por acción (put + calls).
// Ciclos viejos sin put asignado: precio_entrada (que entonces ya traía descontada la prima del put).
const costoBaseCiclo = (posiciones) => {
    const primasCalls = posiciones
        .filter((p) => p.tipo_operacion === 'COVERED_CALL' && PRIMA_COBRADA.includes(p.estado))
        .reduce((a, p) => a + (Number(p.prima_cobrada) || 0), 0);
    const put = putAsignadoDe(posiciones);
    if (put) return put.strike - (Number(put.prima_cobrada) || 0) - primasCalls;
    const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES');
    return acciones ? Number(acciones.precio_entrada) - primasCalls : null;
};

// Precio por acción al que se compraron las acciones: el strike del put asignado.
const precioCompraAcciones = (posiciones, acciones) => {
    const put = putAsignadoDe(posiciones);
    return put ? put.strike : Number(acciones.precio_entrada);
};

// Recalcula y guarda el costo base de las acciones abiertas del ciclo (después de llenar o cancelar una call).
const actualizarCostoBaseAcciones = async (ciclo_id) => {
    const posiciones = await Posicion.find({ ciclo_id });
    const acciones = posiciones.find((p) => p.tipo_operacion === 'ACCIONES' && p.estado === 'ABIERTA');
    if (!acciones) return;
    acciones.costo_base_ajustado = r2(costoBaseCiclo(posiciones));
    await acciones.save();
};

// 1. ANÁLISIS (sin guardar)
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
        primas_totales: (prima ?? 0) * MULTIPLICADOR * cant,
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

            // Las acciones se compran al strike; el costo base descuenta la prima (spec the-wheel)
            const acciones = new Posicion({
                ticker: doc.ticker, tipo_operacion: 'ACCIONES', contratos: doc.contratos,
                precio_entrada: doc.strike,
                costo_base_ajustado: r2(doc.strike - doc.prima_cobrada),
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
export const resumenCiclo = async (ciclo_id) => {
    const id = String(ciclo_id ?? '').trim();
    if (!id) throw boom.badRequest('ciclo_id es obligatorio.');

    const posiciones = await Posicion.find({ ciclo_id: id }).sort({ createdAt: 1 });
    if (posiciones.length === 0) throw boom.notFound('No se encontró el ciclo.');

    const opciones = posiciones.filter(esOpcion);
    const primasCobradas = opciones.filter((p) => PRIMA_COBRADA.includes(p.estado)).reduce((a, p) => a + primaTotal(p), 0);
    const primasRealizadas = opciones.filter((p) => OPCION_TERMINADA.includes(p.estado)).reduce((a, p) => a + primaTotal(p), 0);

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
        pl_acciones_realizado: r2(plAcciones),
        pl_realizado_estimado: r2(primasRealizadas + plAcciones),
        costo_base_ajustado: costoBase === null ? null : r2(costoBase),
        historial: posiciones,
        nota: 'P/L realizado = primas de opciones ya terminadas (expiradas, asignadas o ejercidas) + '
            + '(strike de la call − strike del put) × 100 × contratos cuando las acciones se vendieron.',
    };
};

// 5. LISTAR (?ticker=&estado=&ciclo_id=&estrategia_id=&limite=&pagina=)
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
const redondearTick = (precio) => {
    const tick = precio < 3 ? 0.01 : 0.05;
    return r2(Math.round(precio / tick) * tick);
};

// Precio límite de la venta:
//  - precio_limite numérico → ese
//  - precio_limite "BID" o "MID" → de la cadena de Alpaca
//  - sin precio_limite → la prima_cobrada de la posición, o el MID si la posición no trae prima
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

// 6. EJECUTAR EN ALPACA (orden límite de venta de la opción)
// body opcional: { precio_limite: número | "BID" | "MID" }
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

    const broker = getBroker('alpaca');
    const cot = await cotizacion(broker, doc, simboloOCC);
    const { limite, origen } = resolverLimite(doc, body, cot);
    await verificarAntesDeEnviar(broker, doc, cot, limite);

    const ordenPayload = {
        symbol: simboloOCC,
        qty: String(doc.contratos),
        side: 'sell',
        type: 'limit',
        limit_price: limite.toFixed(2),
        time_in_force: 'day',
    };

    let respuestaAlpaca;
    try {
        respuestaAlpaca = await broker.enviarOrden(ordenPayload);
    } catch (error) {
        if (error.isBoom && error.output.statusCode === 503) throw error; // Alpaca sin configurar
        const motivo = String(error.message);
        if (motivo.toLowerCase().includes('market hours')) {
            throw boom.badRequest('La bolsa de valores está cerrada. Las órdenes de opciones solo se pueden enviar de 9:30 AM a 4:00 PM (hora de Nueva York).');
        }
        // Rechazos por la cuenta (fondos, acciones, permisos) son del cliente: 422, no 502
        if (/insufficient|buying power|uncovered|not enough|not allowed|permission/i.test(motivo)) {
            throw boom.badData(`Alpaca rechazó la orden: ${motivo}`);
        }
        throw boom.badGateway(`Alpaca rechazó la orden: ${motivo}`);
    }

    // Antes doc.broker y doc.simbolo_occ no existían en el esquema y Mongoose los descartaba al guardar
    doc.estado = 'ENVIADA';
    doc.simbolo_occ = simboloOCC;
    // La prima queda con el límite enviado; /seguimiento la cambia por el precio real de ejecución
    doc.prima_cobrada = limite;
    doc.primas_totales = limite * MULTIPLICADOR * doc.contratos;
    if (doc.tipo_operacion === 'CASH_SECURED_PUT') doc.costo_base_ajustado = r2(doc.strike - limite);
    doc.broker = {
        nombre: 'ALPACA',
        orden_id: respuestaAlpaca.id,
        estado_orden: String(respuestaAlpaca.status ?? '').toUpperCase(),
        enviada_en: new Date(),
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
        simbolo_occ: simboloOCC,
        precio_limite: limite,
        origen_precio: origen,
        alpaca: respuestaAlpaca,
    };
};

// 7. SEGUIMIENTO DE LA ORDEN (ENVIADA → ABIERTA cuando se llena, CANCELADA si no)
export const seguimiento = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);

    if (!doc) throw boom.notFound('Posición no encontrada.');
    if (!doc.broker?.orden_id) throw boom.badRequest('Esta posición no tiene una orden enviada al broker.');

    // Ya no está pendiente: no se vuelve a consultar a Alpaca
    if (doc.estado !== 'ENVIADA') {
        return {
            estado: doc.estado,
            orden: {
                id: doc.broker.orden_id,
                estado_orden: doc.broker.estado_orden ?? null,
                precio_ejecucion: doc.broker.precio_ejecucion ?? null,
            },
            desde_cache: true,
        };
    }

    const orden = await getBroker('alpaca').consultarOrden(doc.broker.orden_id);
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
        doc.primas_totales = precio * MULTIPLICADOR * doc.contratos;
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
        if (bid > 0 && ask >= bid) return { valor: (bid + ask) / 2, fuente: 'MERCADO (mid bid/ask de Alpaca)' };
    } catch (error) {
        console.warn(`wheel.estadoEnVivo: sin cotización de ${p.ticker} ${tipo} ${p.strike} (${error.message}); se usa el valor intrínseco.`);
    }

    return { valor: intrinseco, fuente: 'INTRINSECO (sin valor temporal: la ganancia real hoy es menor)' };
};

// 8. ESTADO EN VIVO (P/L del ciclo a precio de hoy)
// Solo cuenta lo que sigue ABIERTO. El put ASIGNADO ya no existe como opción: antes se sumaba su pérdida
// intrínseca y además la de las acciones (la misma caída contada dos veces).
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
        .reduce((a, p) => a + primaTotal(p), 0);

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
            detalles.push({
                tipo: p.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT VENDIDO' : 'CALL VENDIDA',
                strike: p.strike,
                prima_cobrada: p.prima_cobrada,
                valor_actual: r2(valor),
                fuente_valor: fuente,
                ganancia_flotante: r2(pl),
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
export const obtener = async (id) => {
    validarObjectId(id);
    const doc = await Posicion.findById(id);
    if (!doc) throw boom.notFound('Posición no encontrada.');
    return doc;
};

// 10. ELIMINAR UNA POSICIÓN que no tiene una orden viva en Alpaca (pruebas o registros que nunca se mandaron)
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
const simboloDe = (p) => p.simbolo_occ || construirOCC({
    ticker: p.ticker,
    fecha_vencimiento: p.fecha_vencimiento,
    tipo: p.tipo_operacion === 'CASH_SECURED_PUT' ? 'PUT' : 'CALL',
    strike: p.strike,
});

// Cantidad con signo de una posición de Alpaca (corto = negativo)
const cantidadAlpaca = (p) => {
    const q = Math.abs(Number(p.qty) || 0);
    return String(p.side).toLowerCase() === 'short' ? -q : q;
};

// Qué hacer con una posición de la API que no cuadra con Alpaca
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
export const sincronizar = async () => {
    const broker = getBroker('alpaca');
    const [enAlpaca, enApi] = await Promise.all([
        broker.obtenerPosiciones(),
        Posicion.find({ estado: { $in: ['ENVIADA', 'ABIERTA'] } }).sort({ createdAt: 1 }),
    ]);

    // Ciclos que tienen alguna opción mandada a Alpaca: sus ACCIONES sí deben existir en el broker
    const ciclosAcciones = [...new Set(enApi.filter((p) => p.tipo_operacion === 'ACCIONES').map((p) => p.ciclo_id).filter(Boolean))];
    const ciclosEnBroker = new Set(ciclosAcciones.length
        ? await Posicion.distinct('ciclo_id', { ciclo_id: { $in: ciclosAcciones }, 'broker.orden_id': { $exists: true, $ne: null } })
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

    // Lo que hay en Alpaca y ninguna posición mandada desde la API explica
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