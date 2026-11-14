import boom from '@hapi/boom';
import GammaScalping from '../models/GammaScalping.js';
import { analizarPosicion, valuarPiernas } from '../quant/multipierna.js';
import {
    MULTIPLICADOR,
    DIAS_HABILES_ANIO,
    perfilGamma,
    accionesDeCobertura,
    nivelesRebalanceo,
    griegasNetasPosicion,
    valorOpciones,
    monteCarloGamma,
    plEsperadoDiario,
} from '../quant/gammaScalping.js';
import { validarObjectId } from './referencias.service.js';
import { getBroker, getBrokerDeOrden, nombreParaGuardar } from './brokers/index.js';
import { apartar, liberar, enviarSinDuplicar } from './ordenSegura.service.js';
import { construirOCC } from '../utils/occ.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const UMBRAL_DEFAULT = 10;          // acciones de delta que se toleran antes de rebalancear
const COSTO_ACCION_DEFAULT = 0.005; // USD por acción operada
const COSTO_CONTRATO_DEFAULT = 0.65; // USD por contrato
const DIAS_SIMULACION_DEFAULT = 10;
const TRAYECTORIAS_ANALISIS = 500;
const FACTORES_VOL = [0.6, 0.8, 1, 1.2, 1.5]; // volatilidad realizada / implícita para la tabla de escenarios

const presente = (v) => v !== undefined && v !== null && v !== '';

// Los RangeError del motor son errores de entrada: se convierten en 400
const conMotor = (fn) => {
    try {
        return fn();
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message);
        throw error;
    }
};

const redondear = (x, d = 4) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)) : x);
const redondearObj = (o) => {
    if (Array.isArray(o)) return o.map(redondearObj);
    if (o && typeof o === 'object' && !(o instanceof Date)) return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, redondearObj(v)]));

    return redondear(o);
};

const numeroOpcional = (valor, nombre, { min = 0, estricto = false } = {}) => {
    if (!presente(valor)) return null;
    const n = Number(valor);

    if (!Number.isFinite(n) || (estricto ? n <= min : n < min)) {
        throw boom.badRequest(`${nombre} debe ser un número ${estricto ? 'mayor' : 'mayor o igual'} a ${min}.`);
    }

    return n;
};

// ---------- Armado de la posición ----------

const validarCuerpo = (body) => {
    if (!body || typeof body !== 'object' || Object.keys(body).length === 0) {
        throw boom.badRequest('El cuerpo de la petición está vacío: se necesitan al menos el strike y el mercado.');
    }
    if (!body.mercado || typeof body.mercado !== 'object') {
        throw boom.badRequest('mercado es obligatorio: { precio_subyacente, tasa_libre_riesgo, volatilidad } (y T o fecha_vencimiento).');
    }
};

// Estructuras: LEG (una pierna, como antes), STRADDLE (call + put en el mismo strike), STRANGLE (strikes distintos)
const armarPiernas = (body) => {
    const accion = String(body.accion_inicial ?? 'COMPRA').trim().toUpperCase();

    if (!['COMPRA', 'VENTA'].includes(accion)) throw boom.badRequest('accion_inicial debe ser COMPRA o VENTA.');
    const cantidad = Number(body.cantidad_contratos ?? 1);
    const estructura = String(body.estructura ?? (presente(body.tipo_opcion) ? 'LEG' : 'STRADDLE')).trim().toUpperCase();
    const primas = body.primas ?? {};
    const ivs = body.ivs ?? {};
    const base = { accion, cantidad, fecha_vencimiento: body.fecha_vencimiento };

    if (estructura === 'LEG') {
        const tipo = String(body.tipo_opcion ?? '').trim().toUpperCase();
        const clave = tipo === 'PUT' ? 'put' : 'call';

        return {
            estructura, accion,
            piernas: [{ ...base, tipo, strike: Number(body.strike), prima: body.prima ?? primas[clave], iv: ivs[clave] }],
        };
    }
    if (estructura === 'STRADDLE') {
        const strike = Number(body.strike);

        return {
            estructura, accion,
            piernas: [
                { ...base, tipo: 'CALL', strike, prima: primas.call, iv: ivs.call },
                { ...base, tipo: 'PUT', strike, prima: primas.put, iv: ivs.put },
            ],
        };
    }
    if (estructura === 'STRANGLE') {
        const kc = Number(body.strike_call);
        const kp = Number(body.strike_put);

        if (!(kp < kc)) throw boom.badRequest('En un strangle strike_put debe ser menor que strike_call.');

        return {
            estructura, accion,
            piernas: [
                { ...base, tipo: 'CALL', strike: kc, prima: primas.call, iv: ivs.call },
                { ...base, tipo: 'PUT', strike: kp, prima: primas.put, iv: ivs.put },
            ],
        };
    }

    throw boom.badRequest('estructura debe ser LEG, STRADDLE o STRANGLE.');
};

const leerReglas = (body) => ({
    umbral: numeroOpcional(body.umbral_delta_acciones, 'umbral_delta_acciones') ?? UMBRAL_DEFAULT,
    costoAccion: numeroOpcional(body.costo_por_accion, 'costo_por_accion') ?? COSTO_ACCION_DEFAULT,
    costoContrato: numeroOpcional(body.costo_por_contrato, 'costo_por_contrato') ?? COSTO_CONTRATO_DEFAULT,
});

// ---------- POST /estrategias/gamma-scalping/analizar ----------

const nucleo = (body) => {
    validarCuerpo(body);
    const { estructura, accion, piernas } = armarPiernas(body);
    const reglas = leerReglas(body);
    const analisis = conMotor(() => analizarPosicion(piernas, body.mercado));
    const legs = analisis.piernas;
    const m = {
        S: Number(body.mercado.precio_subyacente),
        r: Number(body.mercado.tasa_libre_riesgo),
        q: presente(body.mercado.dividendos) ? Number(body.mercado.dividendos) : 0,
    };

    return { estructura, accion, analisis, legs, m, reglas, contratos: legs.reduce((a, p) => a + p.cantidad, 0) };
};

const volatilidadPromedio = (legs) => legs.reduce((a, p) => a + p.volatilidad, 0) / legs.length;

// Análisis a partir del núcleo ya armado (así `crear` no arma y simula la posición dos veces)
const analizarNucleo = (body, n) => {
    const { estructura, accion, analisis, legs, m, reglas, contratos } = n;
    const perfil = perfilGamma(legs, m);
    const sigmaImp = volatilidadPromedio(legs);
    const avisos = [...analisis.avisos];

    // 1. Cobertura inicial: acciones = −(Δ neta por acción × 100)
    const { objetivo: acciones } = accionesDeCobertura(analisis.griegas_netas.delta);
    const niveles = nivelesRebalanceo(legs, m, reglas.umbral, acciones);

    // 2. Qué tan caro es el theta frente a lo que la acción suele moverse
    const tabla = FACTORES_VOL.map((f) => {
        const volReal = sigmaImp * f;
        const plDia = plEsperadoDiario(legs, m, volReal) * MULTIPLICADOR;

        return { vol_realizada: volReal, contra_implicita: f, pl_esperado_dia: plDia };
    });

    // 3. Monte Carlo: ¿cuánto gana o pierde en los próximos días con distintas volatilidades realizadas?
    const Tmin = Math.min(...legs.map((p) => p.T));
    const diasMax = Math.ceil(Tmin * DIAS_HABILES_ANIO) - 1;
    const pedidos = numeroOpcional(body.dias_simulacion, 'dias_simulacion', { min: 0, estricto: true });
    const dias = Math.min(pedidos != null ? Math.floor(pedidos) : DIAS_SIMULACION_DEFAULT, diasMax);
    let simulacion = null;

    if (dias >= 1) {
        const volUsuario = numeroOpcional(body.volatilidad_realizada, 'volatilidad_realizada', { min: 0, estricto: true });
        const factores = volUsuario != null ? [volUsuario / sigmaImp] : [0.8, 1, 1.25];
        const opc = { dias, trayectorias: TRAYECTORIAS_ANALISIS, umbralAcciones: reglas.umbral, costoPorAccion: reglas.costoAccion, costoPorContrato: reglas.costoContrato };

        simulacion = {
            supuesto: 'Movimiento browniano geométrico, IV constante, cobertura diaria con el umbral indicado y costos incluidos. '
                + 'Montos en USD de toda la posición.',
            horizonte_dias_habiles: dias,
            escenarios: factores.map((f) => ({
                contra_implicita: f,
                ...conMotor(() => monteCarloGamma(legs, m, { volReal: sigmaImp * f, ...opc })),
            })),
        };
    } else {
        avisos.push('Faltan menos de 2 días hábiles al vencimiento: no se simula (el gamma es extremo y el theta se come la prima).');
    }

    // 4. Avisos propios de la estrategia
    if (perfil.gamma_neta <= 0) {
        avisos.push('La posición NO tiene gamma positiva: vender opciones es "reverse gamma scalping" (corto gamma), '
            + 'gana si la acción se mueve poco y pierde si se mueve mucho. El gamma scalping clásico compra opciones.');
    }
    if (Tmin * 365 < 7) avisos.push('Menos de 7 días al vencimiento: la gamma es muy alta, pero el theta diario también; el margen de error es mínimo.');
    if (perfil.volatilidad_equilibrio != null && sigmaImp > 0) {
        avisos.push(`La posición solo gana si la volatilidad realizada supera ≈ ${(perfil.volatilidad_equilibrio * 100).toFixed(1)}% `
            + `(la implícita pagada es ${(sigmaImp * 100).toFixed(1)}%).`);
    }
    avisos.push('Las acciones de cobertura son una recomendación: este servicio no envía órdenes de acciones al broker.');

    const comprar = acciones > 0;
    const nota = acciones === 0
        ? 'La posición ya está delta-neutral: no hace falta comprar ni vender acciones.'
        : comprar
            ? `Debes COMPRAR ${acciones} acciones para neutralizar el Delta.`
            : `Debes VENDER ${Math.abs(acciones)} acciones para neutralizar el Delta.`;

    return {
        ...analisis,
        avisos,
        estructura,
        accion_inicial: accion,
        // Se conserva el bloque de la versión anterior (lo usa la spec y los .http)
        gamma_scalping_info: {
            acciones_requeridas_para_delta_neutral: acciones,
            nota,
        },
        cobertura: redondearObj({
            acciones_requeridas: acciones,
            accion: acciones === 0 ? 'NINGUNA' : comprar ? 'COMPRA' : 'VENTA',
            capital_cobertura_usd: Math.abs(acciones) * m.S,
            umbral_delta_acciones: reglas.umbral,
            niveles_rebalanceo: niveles,
            costo_inicial_usd: contratos * reglas.costoContrato + Math.abs(acciones) * reglas.costoAccion,
            regla: `Cada vez que la delta total (opciones + acciones) pase de ±${reglas.umbral} acciones, comprar o vender para volver a 0. `
                + 'Eso obliga a vender cuando sube y comprar cuando baja.',
        }),
        perfil_gamma: redondearObj(perfil),
        escenarios_volatilidad: redondearObj(tabla),
        simulacion: redondearObj(simulacion),
        lectura: perfil.movimiento_breakeven_dia != null
            ? `La acción debe moverse al menos $${perfil.movimiento_breakeven_dia.toFixed(2)} (${(perfil.movimiento_breakeven_dia_pct * 100).toFixed(2)}%) `
                + `al día para que la gamma pague el theta de $${Math.abs(perfil.theta_dia_por_contrato).toFixed(2)} diarios.`
            : 'Sin gamma positiva y theta negativa no hay un movimiento de equilibrio que calcular.',
    };
};

export const analizar = (body) => analizarNucleo(body, nucleo(body));

// ---------- POST /estrategias/gamma-scalping ----------

export const crear = async (body) => {
    validarCuerpo(body);
    if (!presente(body.ticker)) throw boom.badRequest('ticker es obligatorio.');
    if (!presente(body.fecha_vencimiento)) throw boom.badRequest('fecha_vencimiento es obligatoria para guardar la posición.');

    const n = nucleo(body);
    const analisis = analizarNucleo(body, n);
    const { estructura, accion, legs, m, reglas, contratos } = n;
    const sigmaImp = volatilidadPromedio(legs);
    const abrir = body.abrir === true;
    const acciones = analisis.gamma_scalping_info.acciones_requeridas_para_delta_neutral;
    const ticker = String(body.ticker).trim().toUpperCase();

    const doc = new GammaScalping({
        ticker,
        estructura,
        tipo_opcion: estructura === 'LEG' ? legs[0].tipo : undefined,
        strike: estructura === 'LEG' || estructura === 'STRADDLE' ? legs[0].strike : undefined,
        strike_call: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'CALL').strike : undefined,
        strike_put: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'PUT').strike : undefined,
        piernas: legs.map((p) => ({
            accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad,
            prima: p.prima, iv: p.volatilidad, fecha_vencimiento: p.fecha_vencimiento,
            prima_origen: p.prima_origen,
            // Símbolo OCC del contrato (estándar de opciones de EE. UU.); lo usa POST /:id/ejecutar
            simbolo_occ: conMotor(() => construirOCC({ ticker, fecha_vencimiento: p.fecha_vencimiento, tipo: p.tipo, strike: p.strike })),
        })),
        fecha_vencimiento: body.fecha_vencimiento,
        cantidad_contratos: Number(body.cantidad_contratos ?? 1),
        accion_inicial: accion,
        mercado: {
            precio_subyacente: m.S,
            tasa_libre_riesgo: m.r,
            volatilidad: numeroOpcional(body.mercado.volatilidad, 'mercado.volatilidad', { estricto: true }) ?? sigmaImp,
            dividendos: m.q,
        },
        umbral_delta_acciones: reglas.umbral,
        costo_por_accion: reglas.costoAccion,
        costo_por_contrato: reglas.costoContrato,
        estado: abrir ? 'ABIERTA' : 'BORRADOR',
        analisis_inicial: {
            credito_neto: analisis.credito_neto,
            delta_neto: analisis.griegas_netas.delta,
            gamma_neta: analisis.griegas_netas.gamma,
            vega_neta: analisis.griegas_netas.vega,
            theta_neta: analisis.griegas_netas.theta,
            acciones_requeridas: acciones,
            gamma_dolar_1pct: analisis.perfil_gamma.gamma_dolar_1pct,
            movimiento_breakeven_dia: analisis.perfil_gamma.movimiento_breakeven_dia,
            volatilidad_equilibrio: analisis.perfil_gamma.volatilidad_equilibrio,
        },
    });

    // abrir: true registra la posición como ABIERTA con la cobertura inicial ya hecha al precio de entrada
    if (abrir) {
        doc.apertura = { fecha: new Date(), precio_subyacente: m.S, prima_neta: analisis.perfil_gamma.prima_neta };
        doc.posicion_acciones = acciones;
        doc.caja_acciones = -acciones * m.S;
        doc.costos_acumulados = contratos * reglas.costoContrato + Math.abs(acciones) * reglas.costoAccion;
    }

    return await doc.save();
};

// ---------- Estado de una posición abierta ----------

// Precio del subyacente: el que manden, o el del broker de la cabecera x-broker (Alpaca por defecto)
const precioActual = async (ticker, manual) => {
    if (presente(manual)) {
        const s = Number(manual);

        if (!(s > 0) || !Number.isFinite(s)) throw boom.badRequest('precio_subyacente debe ser un número mayor a 0.');

        return s;
    }

    let spots = {};

    try {
        spots = await getBroker('alpaca').obtenerSpot([ticker]);
    } catch (error) {
        if (error.isBoom) throw boom.badGateway(`No se pudo obtener el precio de ${ticker} (${error.message}); mándalo en precio_subyacente.`);
        throw error;
    }

    const s = spots[ticker];

    if (!(s > 0)) throw boom.badGateway(`No se pudo obtener el precio de ${ticker}; mándalo en precio_subyacente.`);

    return s;
};

// Revalúa la posición guardada con el precio S de ahora y el tiempo que lleva abierta.
const estadoActual = (doc, S, ahora, volActual = null) => {
    if (doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= ahora.getTime())) {
        throw boom.conflict('Una pierna de la posición ya venció: ciérrala o abre una nueva.');
    }

    const mercado = {
        precio_subyacente: S,
        tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo,
        dividendos: doc.mercado.dividendos ?? 0,
        volatilidad: volActual ?? doc.mercado.volatilidad,
        fecha_referencia: ahora,
    };
    const piernas = doc.piernas.map((p) => ({
        accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad,
        prima: p.prima, iv: volActual ?? p.iv, fecha_vencimiento: p.fecha_vencimiento,
    }));
    const legs = conMotor(() => valuarPiernas(piernas, mercado));
    const m = { S, r: mercado.tasa_libre_riesgo, q: mercado.dividendos };

    const g = griegasNetasPosicion(legs, m.S, m.r, m.q);
    const primaNeta = legs.reduce((a, p) => a + p.signo * p.cantidad * p.prima, 0);
    const plOpciones = (valorOpciones(legs, m.S, m.r, m.q) - primaNeta) * MULTIPLICADOR;
    const plAcciones = doc.caja_acciones + doc.posicion_acciones * S;
    const deltaOpciones = g.delta * MULTIPLICADOR;
    const deltaTotal = deltaOpciones + doc.posicion_acciones;
    const aOperar = accionesDeCobertura(g.delta, doc.posicion_acciones).ajuste;
    const apertura = doc.apertura?.fecha ? new Date(doc.apertura.fecha) : null;

    return {
        precio_subyacente: S,
        calculado_en: ahora.toISOString(),
        dias_abierta: apertura ? (ahora.getTime() - apertura.getTime()) / MS_POR_DIA : null,
        volatilidad_usada: volActual ?? 'IV de apertura de cada pierna',
        delta: {
            opciones_en_acciones: deltaOpciones,
            acciones_en_cartera: doc.posicion_acciones,
            total: deltaTotal,
            umbral: doc.umbral_delta_acciones,
        },
        requiere_rebalanceo: Math.abs(deltaTotal) > doc.umbral_delta_acciones,
        acciones_a_operar: aOperar, // + comprar, − vender, para volver a delta 0
        recomendacion: aOperar === 0
            ? 'Delta neutral: no hace falta operar.'
            : `${aOperar > 0 ? 'COMPRAR' : 'VENDER'} ${Math.abs(aOperar)} acciones para volver a delta 0.`,
        niveles_rebalanceo: nivelesRebalanceo(legs, m, doc.umbral_delta_acciones, doc.posicion_acciones),
        griegas_netas: g,
        perfil_gamma: perfilGamma(legs, m),
        resultado: {
            pl_opciones: plOpciones,
            pl_acciones: plAcciones,
            costos: -doc.costos_acumulados,
            pl_total: plOpciones + plAcciones - doc.costos_acumulados,
        },
    };
};

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);

    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');

    return doc;
};

const cargarAbierta = async (id) => {
    const doc = await cargar(id);

    if (doc.estado !== 'ABIERTA') {
        throw boom.conflict('La posición debe estar ABIERTA (ejecútala en el broker con POST /:id/ejecutar y consulta GET /:id/orden, o créala con abrir: true).');
    }

    return doc;
};

// ---------- POST /estrategias/gamma-scalping/:id/ejecutar ----------
// Manda al broker (x-broker: alpaca | webull | ibkr; Alpaca por defecto) la compra de las opciones (el straddle)
// como una sola orden límite. El broker que la recibe se guarda en broker.nombre y /orden y /cerrar van a ese broker. Las acciones de cobertura
// NO se mandan: se calculan y se anotan cuando la orden se llena (GET /:id/orden), igual que con abrir: true.

// Estado de la orden (formato de Alpaca; los adaptadores de Webull e IBKR lo traducen) → estado de la posición
const ESTADO_POR_ORDEN = { filled: 'ABIERTA', canceled: 'CANCELADA', expired: 'CANCELADA', rejected: 'RECHAZADA' };

const primaNetaDe = (piernas) => piernas.reduce((a, p) => a + (p.accion === 'COMPRA' ? 1 : -1) * p.cantidad * p.prima, 0);

// Símbolo OCC de una pierna (las posiciones guardadas antes de esta versión no lo traen: se arma aquí)
const occDe = (doc, p) => p.simbolo_occ
    ?? conMotor(() => construirOCC({ ticker: doc.ticker, fecha_vencimiento: p.fecha_vencimiento, tipo: p.tipo, strike: p.strike }));

// Orden de Alpaca para abrir (buy_to_open) o cerrar (sell_to_close) todas las piernas.
// `limite` por acción: positivo = débito, negativo = crédito (convención de las órdenes mleg de Alpaca).
const armarOrden = (doc, { intent, limite, clientOrderId }) => {
    const abrir = intent === 'buy_to_open';
    const base = { type: 'limit', time_in_force: 'day', client_order_id: clientOrderId };

    if (doc.piernas.length === 1) {
        const p = doc.piernas[0];

        return {
            ...base,
            symbol: occDe(doc, p),
            qty: String(p.cantidad),
            side: abrir ? 'buy' : 'sell',
            position_intent: intent,
            limit_price: Math.abs(limite).toFixed(2), // en una sola pata el límite siempre es positivo
        };
    }

    return {
        ...base,
        order_class: 'mleg',
        qty: String(doc.cantidad_contratos),
        limit_price: limite.toFixed(2),
        legs: doc.piernas.map((p) => ({
            symbol: occDe(doc, p),
            ratio_qty: '1',
            side: abrir ? 'buy' : 'sell',
            position_intent: intent,
        })),
    };
};

export const ejecutar = async (id, body = {}) => {
    const doc = await cargar(id);

    if (doc.estado !== 'BORRADOR') throw boom.conflict(`Solo se ejecuta una posición en BORRADOR (estado actual: ${doc.estado}).`);
    if (doc.accion_inicial !== 'COMPRA') {
        throw boom.badData('Solo se ejecuta la versión clásica (accion_inicial: COMPRA). Vender opciones descubiertas lo rechaza el broker.');
    }
    if (doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= Date.now())) {
        throw boom.conflict('Una pierna ya venció: crea una posición con un vencimiento futuro.');
    }
    // En un STRADDLE/STRANGLE cada pierna lleva la misma cantidad y la orden mleg usa ratio 1:1 × cantidad_contratos
    if (doc.piernas.length > 1 && doc.piernas.some((p) => p.cantidad !== doc.cantidad_contratos)) {
        throw boom.badData('Cada pierna debe tener la misma cantidad que cantidad_contratos para mandarla como una orden mleg.');
    }

    // Con primas del modelo (Black-Scholes) el precio límite sería inventado: la orden no se llenaría o se llenaría cara
    const delModelo = doc.piernas.filter((p) => p.prima_origen !== 'MERCADO');

    if (delModelo.length) {
        const detalle = delModelo.map((p) => `${p.tipo} ${p.strike}`).join(' | ');

        throw boom.badData(`No se puede ejecutar: las primas de ${detalle} vienen del modelo Black-Scholes, no del mercado. `
            + 'Vuelve a guardar la posición mandando primas: { call, put } reales de la cadena de opciones '
            + '(GET /recomendaciones ya las trae en body_para_guardar).');
    }

    // Precio límite por acción: la prima neta que se paga (o la que mande el usuario)
    const limite = numeroOpcional(body?.precio_limite, 'precio_limite', { estricto: true }) ?? primaNetaDe(doc.piernas);

    if (!(limite > 0)) throw boom.badRequest('El débito del straddle debe ser mayor a 0.');

    const broker = getBroker('alpaca');            // la cabecera x-broker gana; si no viene, Alpaca
    const nombre = nombreParaGuardar('alpaca');    // ALPACA, WEBULL o IBKR: /orden y /cerrar usan este broker
    const requerido = limite * MULTIPLICADOR * doc.cantidad_contratos;

    // ¿Alcanza el poder de compra? (si el broker no lo reporta, se deja que el broker decida)
    const cuenta = await broker.obtenerCuenta();
    const disponible = Number(cuenta?.options_buying_power ?? cuenta?.buying_power);

    if (Number.isFinite(disponible) && requerido > disponible) {
        throw boom.badData(`No alcanza el poder de compra: el straddle cuesta ~$${redondear(requerido, 2)} y tienes $${redondear(disponible, 2)}.`);
    }

    const clientOrderId = `gamma-${doc._id}-abrir`;
    const orden = armarOrden(doc, { intent: 'buy_to_open', limite, clientOrderId });

    // Candado: si llegan dos peticiones al mismo tiempo, solo una manda la orden; la otra recibe 409
    await apartar(GammaScalping, doc, { 'broker.orden_id': { $in: [null] } }, `/estrategias/gamma-scalping/${doc._id}/orden`);
    try {
        const resp = await enviarSinDuplicar(broker, orden);

        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre,
            orden_id: resp.id,
            client_order_id: clientOrderId,
            estado_orden: String(resp.status ?? '').toUpperCase(),
            precio_limite: limite,
            enviada_en: new Date(),
        };
        doc.piernas.forEach((p) => { p.simbolo_occ = occDe(doc, p); });
        await doc.save();

        return {
            mensaje: `Orden del straddle enviada a ${nombre}. Consulta GET /:id/orden hasta que se llene; ahí se registra la cobertura inicial.`,
            broker: nombre,
            estado: doc.estado,
            orden_id: resp.id,
            client_order_id: clientOrderId,
            precio_limite: redondear(limite, 2),
            debito_total_usd: redondear(requerido, 2),
            orden_enviada: orden,
            alpaca: resp,
        };
    } finally {
        await liberar(GammaScalping, doc._id);
    }
};

// ---------- GET /estrategias/gamma-scalping/:id/orden ----------
// Revisa en el broker donde se mandó (broker.nombre) la orden de apertura. Si se llenó, la posición pasa a ABIERTA con el precio real pagado
// y se anota la cobertura inicial (acciones calculadas con el precio de ese momento).

export const ordenEstado = async (id, query = {}) => {
    const doc = await cargar(id);

    if (!doc.broker?.orden_id) throw boom.badRequest('Esta posición no tiene una orden enviada al broker (usa POST /:id/ejecutar).');

    // Fuera de ENVIADA la orden de apertura ya no cambia: se responde lo guardado sin consultar al broker
    if (doc.estado !== 'ENVIADA') {
        return {
            estado: doc.estado,
            desde_cache: true,
            broker: doc.broker.nombre ?? null,
            orden: {
                id: doc.broker.orden_id,
                estado_orden: doc.broker.estado_orden ?? null,
                precio_limite: doc.broker.precio_limite ?? null,
                precio_ejecucion: doc.broker.precio_ejecucion ?? null,
                cantidad_ejecutada: doc.broker.cantidad_ejecutada ?? null,
            },
        };
    }

    const broker = getBrokerDeOrden(doc.broker?.nombre); // el broker donde se mandó; otra cabecera x-broker → 409
    const orden = await broker.consultarOrden(doc.broker.orden_id);
    const estadoAlpaca = String(orden?.status ?? '').toLowerCase();
    const llenado = Number(orden?.filled_qty ?? 0);
    const precio = Number(orden?.filled_avg_price);
    let nuevo = ESTADO_POR_ORDEN[estadoAlpaca] ?? doc.estado;

    // Cancelada o expirada con una parte llenada: queda abierta solo por los contratos llenados
    if (nuevo === 'CANCELADA' && llenado > 0) nuevo = 'ABIERTA';

    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.cantidad_ejecutada = llenado;
    doc.broker.actualizada_en = new Date();
    if (Number.isFinite(precio) && precio > 0) doc.broker.precio_ejecucion = precio;

    let apertura = null;

    if (nuevo === 'ABIERTA' && doc.estado !== 'ABIERTA') {
        const ahora = new Date();
        const S = await precioActual(doc.ticker, query.precio_subyacente);

        if (llenado > 0 && llenado !== doc.cantidad_contratos) {
            doc.cantidad_contratos = llenado;
            doc.piernas.forEach((p) => { p.cantidad = llenado; });
        }

        // Lo que de verdad se pagó, repartido entre las piernas en proporción a su prima (así el P/L del
        // seguimiento se mide contra el precio real y no contra el límite)
        const pagado = Number.isFinite(precio) && precio > 0 ? precio : doc.broker.precio_limite;
        const primaNeta = primaNetaDe(doc.piernas);

        if (pagado > 0 && primaNeta > 0 && Math.abs(pagado - primaNeta) > 1e-9) {
            const factor = pagado / primaNeta;

            doc.piernas.forEach((p) => { p.prima = p.prima * factor; });
        }

        // Cobertura inicial con la delta de ahora (no con la de cuando se guardó el borrador)
        const legs = conMotor(() => valuarPiernas(
            doc.piernas.map((p) => ({ accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad, prima: p.prima, iv: p.iv, fecha_vencimiento: p.fecha_vencimiento })),
            { precio_subyacente: S, tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo, dividendos: doc.mercado.dividendos ?? 0, volatilidad: doc.mercado.volatilidad, fecha_referencia: ahora }
        ));
        const g = griegasNetasPosicion(legs, S, doc.mercado.tasa_libre_riesgo, doc.mercado.dividendos ?? 0);
        const { objetivo: acciones } = accionesDeCobertura(g.delta);
        const contratos = doc.piernas.reduce((a, p) => a + p.cantidad, 0);

        doc.apertura = { fecha: ahora, precio_subyacente: S, prima_neta: primaNetaDe(doc.piernas) };
        doc.posicion_acciones = acciones;
        doc.caja_acciones = -acciones * S;
        doc.costos_acumulados = contratos * doc.costo_por_contrato + Math.abs(acciones) * doc.costo_por_accion;
        doc.analisis_inicial = { ...(doc.analisis_inicial ?? {}), acciones_requeridas: acciones, delta_neto: g.delta, gamma_neta: g.gamma, vega_neta: g.vega, theta_neta: g.theta };

        apertura = {
            precio_subyacente: S,
            prima_pagada_por_accion: redondear(pagado, 4),
            cobertura_inicial: {
                acciones,
                accion: acciones === 0 ? 'NINGUNA' : acciones > 0 ? 'COMPRA' : 'VENTA',
                nota: 'Las acciones de cobertura se ANOTAN, no se mandan al broker: opéralas tú en el broker y registra los ajustes con POST /:id/ajustar.',
            },
        };
    }

    doc.estado = nuevo;
    await doc.save();

    return redondearObj({
        estado: doc.estado,
        llenada: nuevo === 'ABIERTA',
        broker: doc.broker.nombre ?? null,
        ...(apertura && { apertura }),
        orden_alpaca: orden,
    });
};

// ---------- POST /estrategias/gamma-scalping/:id/cerrar ----------
// Cierra la posición: vende las opciones (en el broker donde se abrieron; si se abrió a mano, solo se registra) y liquida las
// acciones de cobertura al precio actual. Calcula el P/L final y deja la posición en CERRADA.

// Valor por acción de las opciones hoy (modelo), o su intrínseco si ya vencieron
const valorOpcionesHoy = (doc, S, ahora) => {
    const vencidas = doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= ahora.getTime());

    if (vencidas) {
        return doc.piernas.reduce((a, p) => {
            const intr = p.tipo === 'CALL' ? Math.max(S - p.strike, 0) : Math.max(p.strike - S, 0);

            return a + (p.accion === 'COMPRA' ? 1 : -1) * p.cantidad * intr;
        }, 0);
    }
    const legs = conMotor(() => valuarPiernas(
        doc.piernas.map((p) => ({ accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad, prima: p.prima, iv: p.iv, fecha_vencimiento: p.fecha_vencimiento })),
        { precio_subyacente: S, tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo, dividendos: doc.mercado.dividendos ?? 0, volatilidad: doc.mercado.volatilidad, fecha_referencia: ahora }
    ));

    return valorOpciones(legs, S, doc.mercado.tasa_libre_riesgo, doc.mercado.dividendos ?? 0);
};

export const cerrar = async (id, body = {}) => {
    const doc = await cargar(id);

    if (doc.estado !== 'ABIERTA') throw boom.conflict(`Solo se cierra una posición ABIERTA (estado actual: ${doc.estado}).`);

    const ahora = new Date();
    const S = await precioActual(doc.ticker, body?.precio_subyacente);
    const valorManual = numeroOpcional(body?.valor_opciones, 'valor_opciones');
    const abiertaEnBroker = String(doc.broker?.estado_orden ?? '').toUpperCase() === 'FILLED' && body?.solo_registro !== true;

    let valor;
    let origen;
    let ordenCierre = null;

    if (abiertaEnBroker) {
        // Venta de las opciones en el broker donde se abrieron. Límite = lo que se quiere recibir (el usuario o el valor de modelo).
        const credito = valorManual ?? valorOpcionesHoy(doc, S, ahora);

        if (!(credito > 0)) throw boom.badRequest('valor_opciones (crédito por acción al vender las opciones) debe ser mayor a 0.');
        const clientOrderId = `gamma-${doc._id}-cerrar`;
        const orden = armarOrden(doc, { intent: 'sell_to_close', limite: -credito, clientOrderId }); // negativo = crédito
        const broker = getBrokerDeOrden(doc.broker?.nombre); // se cierra donde se abrió; otra cabecera x-broker → 409

        await apartar(GammaScalping, doc, { 'broker.orden_cierre_id': { $in: [null] } }, `/estrategias/gamma-scalping/${doc._id}`);
        try {
            const resp = await enviarSinDuplicar(broker, orden);
            const precio = Number(resp?.filled_avg_price);

            doc.broker.orden_cierre_id = resp.id;
            doc.broker.client_order_id_cierre = clientOrderId;
            doc.broker.estado_orden_cierre = String(resp.status ?? '').toUpperCase();
            valor = Number.isFinite(precio) && precio > 0 ? precio : credito;
            origen = String(doc.broker?.nombre ?? 'ALPACA').toUpperCase();
            ordenCierre = { id: resp.id, estado: resp.status, precio_limite: redondear(credito, 2), orden_enviada: orden };
        } finally {
            await liberar(GammaScalping, doc._id);
        }
    } else if (valorManual != null) {
        valor = valorManual;
        origen = 'MANUAL';
    } else {
        valor = valorOpcionesHoy(doc, S, ahora);
        origen = 'MODELO';
    }

    const contratos = doc.piernas.reduce((a, p) => a + p.cantidad, 0);
    const plOpciones = (valor - primaNetaDe(doc.piernas)) * MULTIPLICADOR;
    const plAcciones = doc.caja_acciones + doc.posicion_acciones * S;   // las acciones se liquidan a S
    const costosCierre = Math.abs(doc.posicion_acciones) * doc.costo_por_accion + contratos * doc.costo_por_contrato;
    const costos = doc.costos_acumulados + costosCierre;

    doc.cierre = {
        fecha: ahora, precio_subyacente: S, valor_opciones: valor, origen_valor: origen,
        pl_opciones: plOpciones, pl_acciones: plAcciones, costos, pl_total: plOpciones + plAcciones - costos,
    };
    doc.caja_acciones += doc.posicion_acciones * S;
    doc.posicion_acciones = 0;
    doc.costos_acumulados = costos;
    doc.estado = 'CERRADA';
    await doc.save();

    return redondearObj({
        estado: doc.estado,
        cierre: doc.cierre,
        ...(ordenCierre && { orden_cierre: ordenCierre }),
        aviso: abiertaEnBroker
            ? `Las opciones se mandaron a vender en ${doc.broker?.nombre ?? 'ALPACA'}; el P/L usa el precio límite si todavía no se llena (revísala en GET /orders/:id). `
              + 'Las acciones de cobertura NO se mandan: ciérralas tú en el broker.'
            : 'Cierre registrado sin mandar órdenes al broker.',
    });
};

// ---------- GET /estrategias/gamma-scalping/:id/seguimiento ----------

export const seguimiento = async (id, query = {}) => {
    const doc = await cargarAbierta(id);
    const S = await precioActual(doc.ticker, query.precio_subyacente);
    const vol = numeroOpcional(query.volatilidad_actual, 'volatilidad_actual', { estricto: true });

    return redondearObj({
        id: String(doc._id),
        ticker: doc.ticker,
        estructura: doc.estructura,
        ajustes_realizados: doc.ajustes.length,
        ...estadoActual(doc, S, new Date(), vol),
    });
};

// ---------- POST /estrategias/gamma-scalping/:id/ajustar ----------

// Rebalancea la delta. Sin cantidad_acciones, el servidor calcula cuántas acciones operar para volver a delta 0
// (y solo ajusta si la delta salió del umbral, o si mandan forzar: true). El P/L lo calcula el servidor.
export const ajustar = async (id, body = {}) => {
    const doc = await cargarAbierta(id);
    const ahora = new Date();
    const S = await precioActual(doc.ticker, body?.precio_subyacente);
    const vol = numeroOpcional(body?.volatilidad_actual, 'volatilidad_actual', { estricto: true });
    const antes = estadoActual(doc, S, ahora, vol);

    let accion = null;
    let cantidad = 0;

    if (presente(body?.cantidad_acciones)) {
        cantidad = Number(body.cantidad_acciones);
        accion = String(body.accion ?? '').trim().toUpperCase();
        if (!Number.isInteger(cantidad) || cantidad < 1) throw boom.badRequest('cantidad_acciones debe ser un entero mayor o igual a 1.');
        if (!['COMPRA', 'VENTA'].includes(accion)) throw boom.badRequest('accion debe ser COMPRA o VENTA.');
    } else if (antes.requiere_rebalanceo || body?.forzar === true) {
        cantidad = Math.abs(antes.acciones_a_operar);
        accion = antes.acciones_a_operar > 0 ? 'COMPRA' : 'VENTA';
    }

    if (cantidad === 0) {
        return redondearObj({
            rebalanceado: false,
            mensaje: `Delta total ${antes.delta.total.toFixed(1)} dentro de la banda ±${antes.delta.umbral}: no hace falta rebalancear.`,
            seguimiento: antes,
        });
    }

    // Lo que se leyó de la base: si cambia antes de guardar, otra solicitud ajustó al mismo tiempo
    const accionesLeidas = doc.posicion_acciones;
    const ajustesLeidos = doc.ajustes.length;

    // Libro de acciones: compras restan efectivo, ventas lo suman
    const firmado = accion === 'COMPRA' ? cantidad : -cantidad;

    doc.posicion_acciones += firmado;
    doc.caja_acciones -= firmado * S;
    doc.costos_acumulados += cantidad * doc.costo_por_accion;

    const despues = estadoActual(doc, S, ahora, vol);

    const nuevoAjuste = {
        fecha: ahora,
        precio_subyacente: S,
        accion,
        cantidad_acciones: cantidad,
        acciones_totales: doc.posicion_acciones,
        delta_antes: antes.delta.total,
        delta_despues: despues.delta.total,
        pl_acumulado: despues.resultado.pl_total,
    };

    // Control de concurrencia: se guarda SOLO si la posición sigue como se leyó (mismas acciones y mismo número
    // de ajustes). Con doc.save() dos ajustes simultáneos calculaban sobre la misma foto y el segundo pisaba al
    // primero: quedaban dos ajustes en el historial pero las acciones de uno solo.
    const actualizado = await GammaScalping.findOneAndUpdate(
        { _id: doc._id, estado: 'ABIERTA', posicion_acciones: accionesLeidas, ajustes: { $size: ajustesLeidos } },
        {
            $set: {
                posicion_acciones: doc.posicion_acciones,
                caja_acciones: doc.caja_acciones,
                costos_acumulados: doc.costos_acumulados,
            },
            $push: { ajustes: nuevoAjuste },
        },
        { new: true }
    );

    if (!actualizado) {
        throw boom.conflict('Otra solicitud ajustó esta posición al mismo tiempo. Consulta el seguimiento y vuelve a intentar.');
    }

    const ultimo = actualizado.ajustes[actualizado.ajustes.length - 1];

    return {
        rebalanceado: true,
        ajuste: {
            fecha: ultimo.fecha,
            precio_subyacente: redondear(ultimo.precio_subyacente),
            accion: ultimo.accion,
            cantidad_acciones: ultimo.cantidad_acciones,
            acciones_totales: ultimo.acciones_totales,
            delta_antes: redondear(ultimo.delta_antes),
            delta_despues: redondear(ultimo.delta_despues),
            pl_acumulado: redondear(ultimo.pl_acumulado, 2),
        },
        seguimiento: redondearObj(despues),
        posicion: actualizado,
    };
};

// ---------- GET /estrategias/gamma-scalping (?ticker=&estado=&limite=&pagina=) ----------

export const listar = async (query = {}) => {
    const filtro = {};
    if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || 50, 1), 200);
    const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);

    const [total, items] = await Promise.all([
        GammaScalping.countDocuments(filtro),
        GammaScalping.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);

    return { total, pagina, limite, items };
};

// ---------- GET /estrategias/gamma-scalping/:id ----------

export const obtener = async (id) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);

    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');

    return doc;
};

// ---------- DELETE /estrategias/gamma-scalping/:id (ABIERTA pide ?confirmar=true) ----------
// Este módulo no manda órdenes al broker: borrar solo quita el registro de MongoDB.

export const eliminar = async (id, query = {}) => {
    const doc = await obtener(id);

    if (['ABIERTA', 'ENVIADA'].includes(doc.estado) && String(query.confirmar) !== 'true') {
        throw boom.conflict(`La posición está ${doc.estado} (puede tener una orden o ajustes registrados): manda ?confirmar=true para borrarla. `
            + 'Borrar NO cancela nada en el broker.');
    }

    await doc.deleteOne();

    return doc;
};