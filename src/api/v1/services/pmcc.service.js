import boom from '@hapi/boom';
import PMCC from '../models/pmcc.js';
import { construirOCC, leerOCC } from '../utils/occ.js';
import { validarObjectId } from '../services/referencias.service.js';
import { getBroker } from '../services/brokers/index.js';
import { precioBS, griegas } from '../quant/valuar.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Regla de CLAUDE.md: el LEAPS va en el dinero con delta de 0.80 o más
export const DELTA_MIN_LEAPS = 0.80;

// Parámetros del nuevo corto al rolar (mismos objetivos que el optimizador)
const VENTANA_CORTO = { desde: 30, hasta: 45, objetivo: 35 };
const DELTA_CORTO = { min: 0.15, max: 0.40, objetivo: 0.30 };
const SPREAD_MAX = 0.15;

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await PMCC.findById(id);

    if (!doc) throw boom.notFound('Posición PMCC no encontrada.');

    return doc;
};

/* ---------- Valuación (motor F0: quant/valuar.js) ---------- */
const bsCall = (S, K, T, r, v, q = 0) =>
    T <= 0 ? Math.max(S - K, 0) : precioBS('CALL', S, K, T, r, v, q);

const griegasCall = (S, K, T, r, v, q = 0) => griegas('CALL', S, K, T, r, v, q);

const r4 = (x) => Number(x.toFixed(4));
const r2 = (x) => Number(x.toFixed(2));
const redondearObj = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v.toFixed(6))]));

/* ---------- Helpers de cadena para el rol ---------- */
const presente = (v) => v !== undefined && v !== null && v !== '';
const mid = (c) => (Number(c.bid) + Number(c.ask)) / 2;
const spreadRel = (c) => (Number(c.ask) - Number(c.bid)) / mid(c);
const conPrecio = (c) => Number(c.bid) > 0 && Number(c.ask) > 0 && Number(c.ask) >= Number(c.bid);
const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;
const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);
const fechaISO = (fecha) => new Date(fecha).toISOString().slice(0, 10);
const aniosHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_ANIO;
const snapshotsDe = (crudo) => crudo?.snapshots ?? crudo ?? {};

const leerCalls = (snapshots) => {
    const salida = [];

    for (const [occ, snap] of Object.entries(snapshots ?? {})) {
        let meta;

        try { meta = leerOCC(occ); } catch { continue; }

        if (meta.tipo !== 'CALL') continue;

        salida.push({
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid: snap?.latestQuote?.bp ?? null,
            ask: snap?.latestQuote?.ap ?? null,
            delta: snap?.greeks?.delta != null ? Number(snap.greeks.delta) : null,
            iv: snap?.impliedVolatility != null ? Number(snap.impliedVolatility) : null,
        });
    }

    return salida;
};

const resolverSpot = async ({ body, doc, ticker, broker }) => {
    if (presente(body.precio_subyacente)) {
        const s = Number(body.precio_subyacente);

        if (!(s > 0)) throw boom.badRequest('precio_subyacente debe ser mayor que 0.');

        return s;
    }

    try {
        const spots = await broker.obtenerSpot([ticker]);
        const s = Number(spots?.[ticker]);

        if (s > 0) return s;
    } catch (error) {
        console.warn(`No se pudo obtener el spot de ${ticker}: ${error.message}`);
    }

    const s = Number(doc.mercado?.precio_subyacente);

    if (s > 0) return s;

    throw boom.badGateway('No se pudo obtener el precio del subyacente; mándalo en precio_subyacente.');
};

/* ---------- Fechas ---------- */
// Respaldo si no mandan fecha: 3er viernes del mes (vencimiento mensual estándar)
const tercerViernes = (f) => {
    const primero = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1));
    const offset = (5 - primero.getUTCDay() + 7) % 7;

    return new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1 + offset + 14));
};

// Devuelve { fecha: 'YYYY-MM-DD', T } a partir de fecha exacta o de T
const resolverVencimiento = (fecha, T) => {
    if (fecha) {
        const f = new Date(fecha);

        if (Number.isNaN(f.getTime())) throw boom.badRequest(`Fecha inválida: ${fecha}`);

        return { fecha: f.toISOString().slice(0, 10), T: (f.getTime() - Date.now()) / MS_POR_ANIO };
    }

    const t = Number(T);
    const f = tercerViernes(new Date(Date.now() + t * MS_POR_ANIO));

    return { fecha: f.toISOString().slice(0, 10), T: t };
};

/* ---------- P/L al vencimiento de la pata corta, con la LEAPS aún viva ---------- */
const analisisPMCC = ({ S0, kLeaps, kShort, Tleaps, Tshort, r, vol, q, debito }) => {
    const Tr = Tleaps - Tshort;
    const pl = (S) => bsCall(S, kLeaps, Tr, r, vol, q) - Math.max(S - kShort, 0) - debito;

    let maxG = -Infinity, precioMaxG = 0, breakeven = null, prev = null;

    for (let S = S0 * 0.5; S <= S0 * 1.5; S += 0.25) {
        const v = pl(S);

        if (v > maxG) { maxG = v; precioMaxG = S; }

        if (breakeven === null && prev && prev.v < 0 && v >= 0) {
            breakeven = prev.S + (0 - prev.v) * (S - prev.S) / (v - prev.v);
        }

        prev = { S, v };
    }

    return {
        debito_neto: r4(debito),
        breakevens: breakeven === null ? null : r2(breakeven),
        max_ganancia: r2(maxG),
        precio_max_ganancia: r2(precioMaxG),
        max_perdida: r2(-debito),
    };
};

// 1. Analizar (Stateless)
export const analizar = (body) => {
    if (!body.ticker || !body.k_leaps || !body.k_short) {
        throw boom.badRequest('Se requieren ticker, k_leaps (strike largo) y k_short (strike corto).');
    }

    const S0 = Number(body.precio_subyacente);
    const r = Number(body.tasa_libre_riesgo ?? 0.05);
    const vol = Number(body.volatilidad ?? 0.30);
    const q = Number(body.dividendos ?? 0);
    const kLeaps = Number(body.k_leaps);
    const kShort = Number(body.k_short);

    if (!(S0 > 0)) throw boom.badRequest('precio_subyacente debe ser mayor que 0.');

    const vL = resolverVencimiento(body.fecha_leaps, body.T_leaps);
    const vS = resolverVencimiento(body.fecha_short, body.T_short);

    if (!(vS.T > 0)) throw boom.badRequest('El vencimiento de la pata corta ya pasó o T_short es inválido.');

    if (!(vL.T > vS.T)) throw boom.badRequest('La LEAPS debe vencer después de la pata corta.');

    // Validación de strikes
    if (!Number.isFinite(kLeaps) || !Number.isFinite(kShort)) {
        throw boom.badRequest('k_leaps y k_short deben ser números.');
    }

    if (!(kLeaps < kShort)) {
        throw boom.badRequest('k_leaps debe ser menor que k_short.');
    }

    const armarPierna = (accion, strike, v, primaMercado) => {
        const modelo = bsCall(S0, strike, v.T, r, vol, q);
        const hayMercado = primaMercado !== undefined && primaMercado !== null;

        return {
            accion, tipo: 'CALL', strike, cantidad: 1,
            fecha_vencimiento: v.fecha,
            T: r4(v.T),
            volatilidad: vol,
            prima: r4(hayMercado ? Number(primaMercado) : modelo),
            prima_origen: hayMercado ? 'MERCADO' : 'MODELO',
            prima_modelo: r4(modelo),
            griegas: redondearObj(griegasCall(S0, strike, v.T, r, vol, q)),
        };
    };

    const piernas = [
        armarPierna('COMPRA', kLeaps, vL, body.prima_leaps),
        armarPierna('VENTA', kShort, vS, body.prima_short),
    ];

    const debito = piernas[0].prima - piernas[1].prima;

    // Regla de CLAUDE.md: el ancho debe superar el débito
    const ancho = kShort - kLeaps;

    if (ancho <= debito) {
        throw boom.badData(
            `Estructura inválida: el ancho entre strikes (${r2(ancho)}) debe ser mayor al débito neto (${r2(debito)}).`
        );
    }

    const deltaLeaps = piernas[0].griegas.delta;

    if (deltaLeaps < DELTA_MIN_LEAPS) {
        throw boom.badData(
            `El LEAPS debe tener delta de ${DELTA_MIN_LEAPS} o más para sustituir a las acciones (este tiene ${r2(deltaLeaps)}). ` +
            'Usa un strike más bajo.'
        );
    }

    const analisis = analisisPMCC({ S0, kLeaps, kShort, Tleaps: vL.T, Tshort: vS.T, r, vol, q, debito });

    analisis.ancho_strikes = r2(ancho);
    analisis.margen_ancho_debito = r2(ancho - debito);

    const gNeta = {};

    for (const k of Object.keys(piernas[0].griegas)) {
        gNeta[k] = Number((piernas[0].griegas[k] - piernas[1].griegas[k]).toFixed(6));
    }

    analisis.griegas_netas = gNeta;
    analisis.por_contrato = {
        debito_neto: r2(debito * 100),
        max_ganancia: r2(analisis.max_ganancia * 100),
        max_perdida: r2(analisis.max_perdida * 100),
    };

    return {
        ticker: String(body.ticker).toUpperCase(),
        k_leaps: kLeaps,
        k_short: kShort,
        piernas,
        analisis,
        avisos: [
            'Las patas tienen vencimientos distintos: el P/L al vencimiento se mide en el más cercano (' +
            `${vS.fecha}); el valor de la pata larga se estima con el modelo.`,
        ],
    };
};

// 2. Crear en BORRADOR (con OCC automático)
export const crear = async (body) => {
    const a = analizar(body);

    const doc = new PMCC({
        ticker: a.ticker,
        estado: 'BORRADOR',
        mercado: {
            precio_subyacente: Number(body.precio_subyacente),
            T_leaps: a.piernas[0].T,
            T_short: a.piernas[1].T,
            tasa_libre_riesgo: body.tasa_libre_riesgo ?? 0.05,
            volatilidad: body.volatilidad ?? 0.30,
            dividendos: body.dividendos ?? 0,
        },
        piernas: a.piernas.map((p) => ({
            ...p,
            simbolo_occ: construirOCC({
                ticker: a.ticker,
                fecha_vencimiento: new Date(p.fecha_vencimiento),
                tipo: 'CALL',
                strike: p.strike,
            }),
        })),
        analisis: a.analisis,
    });

    return await doc.save();
};

// 3. Ejecutar en Alpaca
export const ejecutar = async (id) => {
    const doc = await cargar(id);

    if (doc.estado !== 'BORRADOR') throw boom.conflict('Solo se puede ejecutar en BORRADOR.');

    // Si una prima salió del modelo (Black-Scholes) y no del mercado, el precio límite
    // puede estar lejos del real: la orden no se llenaría o se llenaría cara.
    const delModelo = doc.piernas.filter((p) => p.prima_origen !== 'MERCADO');

    if (delModelo.length) {
        const detalle = delModelo
            .map((p) => `${p.accion} strike ${p.strike}`)
            .join(' | ');

        throw boom.badData(
            `No se puede ejecutar: las primas de ${detalle} vienen del modelo Black-Scholes, no del mercado. ` +
            'Vuelve a guardar la PMCC enviando prima_leaps y prima_short reales de la cadena de Alpaca.'
        );
    }

    const legs = doc.piernas.map((p) => {
        if (!p.simbolo_occ) throw boom.badRequest('Las piernas requieren símbolo OCC.');

        return {
            symbol: p.simbolo_occ,
            ratio_qty: String(p.cantidad),
            side: p.accion === 'COMPRA' ? 'buy' : 'sell',
            position_intent: p.accion === 'COMPRA' ? 'buy_to_open' : 'sell_to_open',
        };
    });

    const primaCompra = doc.piernas.find((p) => p.accion === 'COMPRA')?.prima;
    const primaVenta = doc.piernas.find((p) => p.accion === 'VENTA')?.prima;
    const debito = Number(primaCompra) - Number(primaVenta);

    if (!Number.isFinite(debito) || debito <= 0) {
        throw boom.badRequest('No se pudo calcular el débito neto de la posición.');
    }

    const ordenPayload = {
        order_class: 'mleg',
        qty: '1',
        type: 'limit',
        limit_price: debito.toFixed(2),
        time_in_force: 'day',
        legs,
    };

    const broker = getBroker('alpaca');
    const respuesta = await broker.enviarOrden(ordenPayload);

    doc.estado = 'ENVIADA';
    doc.broker = {
        nombre: 'ALPACA',
        orden_id: respuesta.id,
        estado_orden: respuesta.status,
        enviada_en: new Date(),
    };
    await doc.save();

    return { estado: doc.estado, orden_id: respuesta.id };
};

// 4. Seguimiento
export const seguimiento = async (id) => {
    const doc = await cargar(id);

    if (!doc.broker?.orden_id) throw boom.badRequest('No hay orden enviada.');

    // Estados terminales: no volvemos a consultar Alpaca ni sobreescribimos nada
    const ESTADOS_TERMINALES = ['ABIERTA', 'CERRADA', 'EXPIRADA', 'CANCELADA', 'RECHAZADA'];

    if (ESTADOS_TERMINALES.includes(doc.estado)) {
        return {
            estado: doc.estado,
            orden_alpaca: {
                id: doc.broker.orden_id,
                status: doc.broker.estado_orden?.toLowerCase() ?? null,
                filled_avg_price: doc.broker.precio_ejecucion ?? null,
                filled_qty: doc.broker.cantidad_ejecutada ?? null,
                _desdeCache: true,
            },
        };
    }

    const broker = getBroker('alpaca');
    const orden = await broker.consultarOrden(doc.broker.orden_id);

    const estadoAlpaca = String(orden.status ?? '').toLowerCase();

    // Mapeo de estados de Alpaca a estados del PMCC
    const mapa = {
        filled: 'ABIERTA',
        partially_filled: 'PARCIAL',
        canceled: 'CANCELADA',
        rejected: 'RECHAZADA',
        expired: 'EXPIRADA',
    };

    if (mapa[estadoAlpaca]) doc.estado = mapa[estadoAlpaca];

    // Si se canceló o expiró pero ya se había llenado algo, queda PARCIAL (no CANCELADA/EXPIRADA)
    const llenado = Number(orden.filled_qty ?? 0);

    if ((estadoAlpaca === 'canceled' || estadoAlpaca === 'expired') && llenado > 0) {
        doc.estado = 'PARCIAL';
    }
    
    const precio = Number(orden.filled_avg_price);

    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.cantidad_ejecutada = Number(orden.filled_qty ?? 0);
    doc.broker.actualizada_en = new Date();

    if (Number.isFinite(precio) && precio > 0) doc.broker.precio_ejecucion = precio;

    await doc.save();

    return { estado: doc.estado, orden_alpaca: orden };
};

// 5. Rolar el call corto (buy_to_close + sell_to_open en una sola mleg)
export const rolar = async (id, body = {}) => {
    const doc = await cargar(id);

    if (doc.estado !== 'ABIERTA') throw boom.conflict('Solo se puede rolar una PMCC en ABIERTA.');

    const pataCorta = doc.piernas.find((p) => p.accion === 'VENTA' && p.tipo === 'CALL');
    const pataLeaps = doc.piernas.find((p) => p.accion === 'COMPRA' && p.tipo === 'CALL');

    if (!pataCorta?.simbolo_occ) throw boom.badData('La PMCC no tiene pata corta con símbolo OCC.');
    if (!pataLeaps?.simbolo_occ || !pataLeaps.fecha_vencimiento) {
        throw boom.badData('La PMCC no tiene una LEAPS válida para rolar.');
    }

    const vencCorto = new Date(pataCorta.fecha_vencimiento);

    if (Number.isNaN(vencCorto.getTime())) throw boom.badData('La pata corta no tiene un vencimiento válido.');
    if (vencCorto.getTime() <= Date.now()) throw boom.badData('La pata corta ya venció; no se puede rolar.');

    const ticker = doc.ticker;
    const broker = getBroker('alpaca');
    const S0 = await resolverSpot({ body, doc, ticker, broker });

    // Cadena de la ventana 30-45 días para elegir el nuevo corto
    const crudoNuevos = await broker.obtenerCadena(ticker, {
        vencimiento_desde: fechaEnDias(VENTANA_CORTO.desde),
        vencimiento_hasta: fechaEnDias(VENTANA_CORTO.hasta),
        tipo: 'CALL',
    });

    const vencLeaps = new Date(pataLeaps.fecha_vencimiento).getTime();
    const nuevos = leerCalls(snapshotsDe(crudoNuevos))
        .filter((c) => conPrecio(c) && c.delta != null)
        .filter((c) => c.delta >= DELTA_CORTO.min && c.delta <= DELTA_CORTO.max)
        .filter((c) => spreadRel(c) <= SPREAD_MAX)
        .filter((c) => c.strike > S0)
        .filter((c) => new Date(c.fecha_vencimiento).getTime() < vencLeaps)
        .sort((a, b) => {
            const porDelta = Math.abs(a.delta - DELTA_CORTO.objetivo) - Math.abs(b.delta - DELTA_CORTO.objetivo);

            if (porDelta !== 0) return porDelta;

            return Math.abs(diasHasta(a.fecha_vencimiento) - VENTANA_CORTO.objetivo) -
                Math.abs(diasHasta(b.fecha_vencimiento) - VENTANA_CORTO.objetivo);
        });

    if (!nuevos.length) {
        throw boom.badData(
            'No hay candidatos para el nuevo corto (delta 0.15-0.40, vencimiento 30-45 días, ' +
            'fuera del dinero y antes de la LEAPS); ¿mercado cerrado o vencimiento sin contratos con precio?'
        );
    }

    const nuevo = nuevos[0];

    // Segunda cadena, al vencimiento del corto actual, para el costo de recompra
    const crudoActual = await broker.obtenerCadena(ticker, {
        vencimiento: fechaISO(vencCorto),
        tipo: 'CALL',
    });

    const snapActual = snapshotsDe(crudoActual)[pataCorta.simbolo_occ];

    if (!snapActual) {
        throw boom.badData(
            `No se encontró el corto actual (${pataCorta.simbolo_occ}) en la cadena de su vencimiento.`
        );
    }

    const cortoActual = {
        bid: snapActual?.latestQuote?.bp ?? null,
        ask: snapActual?.latestQuote?.ap ?? null,
    };

    if (!conPrecio(cortoActual)) throw boom.badData('El corto actual no tiene precio válido en la cadena.');

    const costoRecompra = mid(cortoActual);
    const primaNuevoCorto = mid(nuevo);
    const debitoPrevio = Number(doc.analisis?.debito_neto);
    let debitoBase;

    if (Number.isFinite(debitoPrevio)) {
        debitoBase = debitoPrevio;
    } else {
        const primaLeapsOriginal = Number(pataLeaps.prima);
        const primaCortoOriginal = Number(pataCorta.prima);

        if (!Number.isFinite(primaLeapsOriginal) || !Number.isFinite(primaCortoOriginal)) {
            throw boom.badData('La PMCC no tiene el débito acumulado ni las primas originales para rolarla.');
        }

        debitoBase = primaLeapsOriginal - primaCortoOriginal;
    }

    const debitoAcumulado = debitoBase + costoRecompra - primaNuevoCorto;
    const ancho = Number(nuevo.strike) - Number(pataLeaps.strike);

    if (!(ancho > debitoAcumulado)) {
        throw boom.badData(
            `Estructura inválida: el ancho entre strikes (${r2(ancho)}) debe ser mayor al débito acumulado ` +
            `(${r2(debitoAcumulado)}).`
        );
    }

    // Igual que ejecutar: positivo = débito, negativo = crédito (convención de Alpaca)
    const limitPrice = mid(cortoActual) - primaNuevoCorto;

    const ordenPayload = {
        order_class: 'mleg',
        qty: '1',
        type: 'limit',
        limit_price: limitPrice.toFixed(2),
        time_in_force: 'day',
        legs: [
            {
                symbol: pataCorta.simbolo_occ,
                ratio_qty: '1',
                side: 'buy',
                position_intent: 'buy_to_close',
            },
            {
                symbol: nuevo.occ,
                ratio_qty: '1',
                side: 'sell',
                position_intent: 'sell_to_open',
            },
        ],
    };

    const respuesta = await broker.enviarOrden(ordenPayload);

    // Datos del corto anterior antes de reemplazar la pierna
    const cortoAnterior = {
        strike: Number(pataCorta.strike),
        fecha_vencimiento: vencCorto,
        prima_recompra: r4(costoRecompra),
    };

    const Tn = Math.max(aniosHasta(nuevo.fecha_vencimiento), 0);
    const r = Number(doc.mercado?.tasa_libre_riesgo ?? 0.05);
    const q = Number(doc.mercado?.dividendos ?? 0);
    const vol = Number(nuevo.iv ?? doc.mercado?.volatilidad ?? 0.30);
    const primaModelo = bsCall(S0, nuevo.strike, Tn, r, vol, q);
    const griegasNuevas = redondearObj(griegasCall(S0, nuevo.strike, Tn, r, vol, q));

    pataCorta.strike = nuevo.strike;
    pataCorta.fecha_vencimiento = new Date(nuevo.fecha_vencimiento);
    pataCorta.T = r4(Tn);
    pataCorta.volatilidad = vol;
    pataCorta.prima = r4(primaNuevoCorto);
    pataCorta.prima_origen = 'MERCADO';
    pataCorta.prima_modelo = r4(primaModelo);
    pataCorta.simbolo_occ = nuevo.occ;
    pataCorta.griegas = griegasNuevas;

    doc.mercado.T_short = r4(Tn);

    // Recalcular análisis con la base de costo acumulada
    const Tleaps = Math.max(aniosHasta(pataLeaps.fecha_vencimiento), 0);
    const griegasLeaps = griegasCall(S0, Number(pataLeaps.strike), Tleaps, r, vol, q);
    const griegasNetas = {};

    for (const k of Object.keys(griegasNuevas)) {
        griegasNetas[k] = Number((griegasLeaps[k] - griegasNuevas[k]).toFixed(6));
    }

    const analisis = analisisPMCC({
        S0,
        kLeaps: Number(pataLeaps.strike),
        kShort: Number(nuevo.strike),
        Tleaps,
        Tshort: Tn,
        r,
        vol,
        q,
        debito: debitoAcumulado,
    });

    analisis.ancho_strikes = r2(ancho);
    analisis.margen_ancho_debito = r2(ancho - debitoAcumulado);
    analisis.griegas_netas = griegasNetas;
    analisis.por_contrato = {
        debito_neto: r2(debitoAcumulado * 100),
        max_ganancia: r2(analisis.max_ganancia * 100),
        max_perdida: r2(analisis.max_perdida * 100),
    };
    doc.analisis = analisis;

    if (!Array.isArray(doc.rolls)) doc.rolls = [];

    doc.rolls.push({
        fecha: new Date(),
        corto_anterior: cortoAnterior,
        corto_nuevo: {
            strike: nuevo.strike,
            fecha_vencimiento: new Date(nuevo.fecha_vencimiento),
            prima: r4(primaNuevoCorto),
        },
        debito_acumulado: r4(debitoAcumulado),
        orden_id: respuesta.id,
        estado_orden: respuesta.status,
    });

    await doc.save();

    return {
        estado: doc.estado,
        orden_id: respuesta.id,
        corto_anterior: cortoAnterior,
        corto_nuevo: {
            strike: nuevo.strike,
            fecha_vencimiento: nuevo.fecha_vencimiento,
            prima: r4(primaNuevoCorto),
        },
        debito_acumulado: r4(debitoAcumulado),
        pmcc: doc,
    };
};