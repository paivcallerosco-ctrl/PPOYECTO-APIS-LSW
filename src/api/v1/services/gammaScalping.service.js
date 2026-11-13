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
import { getBroker } from './brokers/index.js';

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

export const analizar = (body) => {
    const { estructura, accion, analisis, legs, m, reglas, contratos } = nucleo(body);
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

// ---------- POST /estrategias/gamma-scalping ----------

export const crear = async (body) => {
    validarCuerpo(body);
    if (!presente(body.ticker)) throw boom.badRequest('ticker es obligatorio.');
    if (!presente(body.fecha_vencimiento)) throw boom.badRequest('fecha_vencimiento es obligatoria para guardar la posición.');

    const analisis = analizar(body);
    const { estructura, accion, legs, m, reglas, contratos } = nucleo(body);
    const sigmaImp = volatilidadPromedio(legs);
    const abrir = body.abrir === true;
    const acciones = analisis.gamma_scalping_info.acciones_requeridas_para_delta_neutral;

    const doc = new GammaScalping({
        ticker: String(body.ticker).trim().toUpperCase(),
        estructura,
        tipo_opcion: estructura === 'LEG' ? legs[0].tipo : undefined,
        strike: estructura === 'LEG' || estructura === 'STRADDLE' ? legs[0].strike : undefined,
        strike_call: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'CALL').strike : undefined,
        strike_put: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'PUT').strike : undefined,
        piernas: legs.map((p) => ({
            accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad,
            prima: p.prima, iv: p.volatilidad, fecha_vencimiento: p.fecha_vencimiento,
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

// Precio del subyacente: el que manden, o el de Alpaca (así el usuario no tiene que escribir nada)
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

const cargarAbierta = async (id) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);

    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');
    if (doc.estado !== 'ABIERTA') throw boom.conflict('La posición debe estar ABIERTA (créala con abrir: true).');

    return doc;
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

    if (doc.estado === 'ABIERTA' && String(query.confirmar) !== 'true') {
        throw boom.conflict('La posición está ABIERTA y tiene ajustes registrados: manda ?confirmar=true para borrarla.');
    }

    await doc.deleteOne();

    return doc;
};