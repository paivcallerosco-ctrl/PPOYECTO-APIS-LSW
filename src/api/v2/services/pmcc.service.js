// =====================================================================================================
// ARCHIVO: services/pmcc.service.js  →  PMCC (POOR MAN'S COVERED CALL): ANALIZAR, GUARDAR, EJECUTAR, SEGUIR Y ROLAR
// QUÉ ES: un "covered call barato". En vez de comprar 100 acciones compras una call LEAPS muy en el dinero (delta ≥ 0.80,
//   > 1 año) y vendes cada mes una call corta fuera del dinero (delta ≈ 0.30, 30-45 días) para cobrar prima.
// FLUJO: analizar (no guarda) → crear (BORRADOR) → ejecutar (orden mleg) → seguimiento → rolar la call corta.
// CONSTANTES (vienen de utils/pmcc.utils.js): tasa 5 %, volatilidad por defecto 30 %, dividendos 0, LEAPS delta ≥ 0.80,
//   corta delta 0.15-0.40 (objetivo 0.30) a 30-45 días (objetivo 35).
// =====================================================================================================
import boom from '@hapi/boom';
import PMCC from '../models/pmcc.js';
import { construirOCC } from '../utils/occ.js';
import { validarObjectId } from '../services/referencias.service.js';
import { etiquetaBroker, getBroker, getBrokerDeOrden, nombreParaGuardar } from '../services/brokers/index.js';
import { precioBS, griegas } from '../quant/valuar.js';
import { apartar, liberar, enviarSinDuplicar } from './ordenSegura.service.js';
import * as mercado from '../utils/mercado.js';
import {
    MS_POR_DIA, MS_POR_ANIO, POR_DEFECTO, DELTA_MIN_LEAPS, VENTANA_CORTO, DELTA_CORTO,
    presente, r2, r4, mid, conPrecio, diasHasta, aniosHasta, fechaEnDias, snapshotsDe, leerCalls, candidatos,
} from '../utils/pmcc.utils.js';

// Estados en los que la orden ya no cambia: seguimiento no vuelve a consultar Alpaca
// Estados en los que ya no hay nada que preguntarle al broker sobre la orden de apertura.
const ESTADOS_TERMINALES = ['ABIERTA', 'CERRADA', 'EXPIRADA', 'CANCELADA', 'RECHAZADA'];

// Estado de la orden en Alpaca → estado del PMCC
const ESTADO_POR_ORDEN = {
    filled: 'ABIERTA',
    partially_filled: 'PARCIAL',
    canceled: 'CANCELADA',
    rejected: 'RECHAZADA',
    expired: 'EXPIRADA',
};

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await PMCC.findById(id);

    if (!doc) throw boom.notFound('Posición PMCC no encontrada.');

    return doc;
};

/* ---------- Valuación (motor F0: quant/valuar.js) ---------- */
// bsCall: precio [Black-Scholes] de una call. Si T ≤ 0 (ya venció) vale su valor intrínseco: máx(S − K, 0).
const bsCall = (S, K, T, r, v, q = 0) =>
    T <= 0 ? Math.max(S - K, 0) : precioBS('CALL', S, K, T, r, v, q);

const griegasCall = (S, K, T, r, v, q = 0) => griegas('CALL', S, K, T, r, v, q);

const redondearObj = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v.toFixed(6))]));
const fechaISO = (fecha) => new Date(fecha).toISOString().slice(0, 10);

// Orden de varias patas (mleg) de Alpaca. limit positivo = débito, negativo = crédito.
// ordenMleg: las 2 patas en una sola orden límite. limit positivo = pagas (débito); negativo = cobras (crédito).
const ordenMleg = (limit, legs) => ({
    order_class: 'mleg',
    qty: '1',
    type: 'limit',
    limit_price: limit.toFixed(2),
    time_in_force: 'day',
    legs,
});

// Precio límite del rol [Equipo]: a la MITAD entre el precio medio y el "natural".
//   neto medio   = mid(corto actual) − mid(corto nuevo)
//   neto natural = ask(corto actual) − bid(corto nuevo)   (lo que se llena seguro: pagas el ask al recomprar
//                                                           y cobras el bid al vender)
//   límite = medio + FRACCION_ROL × (natural − medio)       → positivo = débito, negativo = crédito (Alpaca).
// EJ: actual 0.80/1.00 y nuevo 2.30/2.50 → medio 0.90 − 2.40 = −1.50; natural 1.00 − 2.30 = −1.30;
//   límite = −1.50 + 0.5 × 0.20 = −1.40 (cobras 1.40 en vez de 1.50, pero es más fácil que se llene).
// Con solo el precio medio la orden se quedaba sin llenar todo el día (el 20-nov-2026 la de AAPL venció así).
export const FRACCION_ROL = 0.5;
export const precioLimiteRol = (actual, nuevo) => {
    const medio = mid(actual) - mid(nuevo);
    const natural = Number(actual.ask) - Number(nuevo.bid);

    return Number((medio + FRACCION_ROL * (natural - medio)).toFixed(2));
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
// 3.er viernes: offset al primer viernes = (5 − día de la semana del día 1 + 7) mod 7; luego + 14 días.
const tercerViernes = (f) => {
    const primero = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1));
    const offset = (5 - primero.getUTCDay() + 7) % 7;

    return new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1 + offset + 14));
};

// Devuelve { fecha: 'YYYY-MM-DD', T } a partir de fecha exacta o de T.
// Sin fecha ni T válido antes daba 500 ("Invalid time value"); ahora responde 400.
const resolverVencimiento = (fecha, T, etiqueta) => {
    if (fecha) {
        const f = new Date(fecha);

        if (Number.isNaN(f.getTime())) throw boom.badRequest(`Fecha inválida en ${etiqueta}: ${fecha}`);

        return { fecha: f.toISOString().slice(0, 10), T: aniosHasta(f) };
    }

    const t = Number(T);

    if (!presente(T) || !Number.isFinite(t) || !(t > 0) || t > 10) {
        throw boom.badRequest(`Falta el vencimiento: manda ${etiqueta} (fecha) o T en años mayor a 0 y hasta 10.`);
    }
    const f = tercerViernes(new Date(Date.now() + t * MS_POR_ANIO));

    return { fecha: f.toISOString().slice(0, 10), T: t };
};

// Número del mercado: si no viene usa el valor por defecto; si viene debe estar en el rango.
const numeroMercado = (valor, porDefecto, nombre, { min, max, minIncluido = false }) => {
    if (!presente(valor)) return porDefecto;
    const n = Number(valor);
    const arriba = minIncluido ? n >= min : n > min;

    if (!Number.isFinite(n) || !arriba || n > max) {
        throw boom.badRequest(`${nombre} debe ser un número ${minIncluido ? 'mayor o igual a' : 'mayor que'} ${min} y hasta ${max}.`);
    }

    return n;
};

/* ---------- P/L al vencimiento de la pata corta, con la LEAPS aún viva ---------- */
// Lo usan analizar (al abrir) y rolar (con el débito acumulado).
// analisisPMCC — FÓRMULA del P/L cuando vence la corta (la LEAPS sigue viva con Tr = T_LEAPS − T_corta años):
//   P/L(S) = BS_call(S, K_LEAPS, Tr) − máx(S − K_corta, 0) − débito
//   La ganancia más alta teórica está justo en S = K_corta (arriba, la corta te quita lo que gana la LEAPS).
//   El breakeven se busca por BISECCIÓN entre 0 y K_corta: 70 vueltas partiendo el intervalo a la mitad
//   (2^70 es tan grande que el error queda en millonésimas de centavo).
const analisisPMCC = ({ S0, kLeaps, kShort, Tleaps, Tshort, r, vol, q, debito, griegasLargo, griegasCorto }) => {
    const Tr = Tleaps - Tshort;
    const pl = (S) => bsCall(S, kLeaps, Tr, r, vol, q) - Math.max(S - kShort, 0) - debito;

    // Bajo Black-Scholes con dividendos no negativos y la volatilidad fija, el valor de
    // la CALL larga aumenta con S, pero su delta es <= 1. Debajo del strike corto el P/L
    // aumenta; encima disminuye (delta_larga - 1 <= 0). Por tanto, su pico teórico
    // está EXACTAMENTE en kShort, aun cuando kShort quede fuera de 0.5x..1.5x S0.
    // OJO: NO es una ganancia garantizada: la LEAPS tiene tiempo por delante y su
    // valor de mercado, IV, dividendos, ejecución y posible asignación pueden cambiar.
    const precioMaxG = kShort;
    const maxG = pl(precioMaxG);
    let breakeven = null;
    if (pl(0) <= 0 && maxG >= 0) {
        // El primer punto de equilibrio está en [0, kShort]; bisección estable.
        let inferior = 0;
        let superior = kShort;
        for (let i = 0; i < 70; i++) {
            const medio = (inferior + superior) / 2;
            if (pl(medio) < 0) inferior = medio;
            else superior = medio;
        }
        breakeven = (inferior + superior) / 2;
    }

    // ancho = K_corta − K_LEAPS. griegas netas = griegas de la LEAPS − griegas de la corta (porque la corta está vendida).
    const ancho = kShort - kLeaps;
    const griegasNetas = {};

    for (const k of Object.keys(griegasCorto)) {
        griegasNetas[k] = Number((griegasLargo[k] - griegasCorto[k]).toFixed(6));
    }

    const maxGanancia = r2(maxG);
    const maxPerdida = r2(-debito);

    return {
        debito_neto: r4(debito),
        breakevens: breakeven === null ? null : r2(breakeven),
        max_ganancia: maxGanancia, // alias histórico: máximo SOLO en el escenario modelado
        ganancia_pico_teorica: r4(maxG),
        modelo_resultado: 'Black-Scholes al vencimiento de la CALL corta, con IV y tasa constantes; la LEAPS sigue vigente.',
        advertencia_resultado: 'Máximo y breakeven son estimaciones del modelo, NO ganancias garantizadas. Hay riesgo de asignación anticipada, cambios en IV, dividendos, spreads y ejecución.',
        precio_max_ganancia: r2(precioMaxG),
        max_perdida: maxPerdida,
        ancho_strikes: r2(ancho),
        margen_ancho_debito: r2(ancho - debito),
        griegas_netas: griegasNetas,
        por_contrato: {
            // × 100 = de "por acción" a "por contrato" (1 contrato = 100 acciones).
            debito_neto: r2(debito * 100),
            max_ganancia: r2(maxG * 100), // alias de ganancia_pico_teorica (no garantizada)
            ganancia_pico_teorica: r2(maxG * 100),
            max_perdida: r2(maxPerdida * 100),
        },
    };
};

/* ---------- Rol pendiente: la PMCC solo cambia cuando la orden del rol se llena ---------- */
const rolPendiente = (doc) => (doc.rolls ?? []).find((r) => r.estado === 'PENDIENTE') ?? null;

// Copia el corto nuevo del rol a la pierna VENTA y recalcula el análisis con el débito acumulado.
// Se llama solo cuando Alpaca confirma que la orden del rol se llenó.
// aplicarRol: cuando el broker confirma que el rol se llenó, la pata corta pasa a ser la nueva y se recalcula todo.
const aplicarRol = (doc, rol, ahora = new Date()) => {
    const pataCorta = doc.piernas.find((p) => p.accion === 'VENTA' && p.tipo === 'CALL');
    const pataLeaps = doc.piernas.find((p) => p.accion === 'COMPRA' && p.tipo === 'CALL');
    const nuevo = rol.corto_nuevo;
    const S0 = Number(rol.precio_subyacente ?? doc.mercado?.precio_subyacente);
    const Tn = Math.max(aniosHasta(nuevo.fecha_vencimiento), 0);
    const r = Number(doc.mercado?.tasa_libre_riesgo ?? POR_DEFECTO.tasa);
    const q = Number(doc.mercado?.dividendos ?? POR_DEFECTO.dividendos);
    const vol = Number(nuevo.volatilidad ?? doc.mercado?.volatilidad ?? POR_DEFECTO.volatilidad);
    const griegasNuevas = redondearObj(griegasCall(S0, nuevo.strike, Tn, r, vol, q));

    pataCorta.strike = nuevo.strike;
    pataCorta.fecha_vencimiento = new Date(nuevo.fecha_vencimiento);
    pataCorta.T = r4(Tn);
    pataCorta.volatilidad = vol;
    pataCorta.prima = r4(nuevo.prima);
    pataCorta.prima_origen = 'MERCADO';
    pataCorta.prima_modelo = r4(bsCall(S0, nuevo.strike, Tn, r, vol, q));
    pataCorta.simbolo_occ = nuevo.simbolo_occ;
    pataCorta.griegas = griegasNuevas;

    doc.mercado.T_short = r4(Tn);

    // Recalcular análisis con la base de costo acumulada
    const Tleaps = Math.max(aniosHasta(pataLeaps.fecha_vencimiento), 0);
    doc.analisis = analisisPMCC({
        S0,
        kLeaps: Number(pataLeaps.strike),
        kShort: Number(nuevo.strike),
        Tleaps,
        Tshort: Tn,
        r,
        vol,
        q,
        debito: Number(rol.debito_acumulado),
        griegasLargo: griegasCall(S0, Number(pataLeaps.strike), Tleaps, r, vol, q),
        griegasCorto: griegasNuevas,
    });

    rol.estado = 'APLICADO';
    rol.aplicado_en = ahora;
};

// Estados de Alpaca con los que la orden del rol ya no se va a llenar
const ORDEN_MUERTA = ['canceled', 'rejected', 'expired'];

// Si hay un rol PENDIENTE consulta su orden en Alpaca: llena → lo aplica; cancelada/rechazada/expirada → CANCELADO;
// otro estado → solo actualiza estado_orden. Guarda el documento y devuelve el resumen del rol (null si no hay).
// revisarRolPendiente: filled → se aplica; canceled/rejected/expired → CANCELADO; otro → solo se actualiza el estado.
const revisarRolPendiente = async (doc) => {
    const rol = rolPendiente(doc);

    if (!rol) return null;

    const orden = await getBrokerDeOrden(doc.broker?.nombre).consultarOrden(rol.orden_id);
    const estadoAlpaca = String(orden?.status ?? '').toLowerCase();
    const llenado = Number(orden?.filled_qty ?? 0);
    const precio = Number(orden?.filled_avg_price);
    const ahora = new Date();

    rol.estado_orden = estadoAlpaca.toUpperCase();
    rol.actualizado_en = ahora;

    if (Number.isFinite(precio) && precio !== 0) rol.precio_ejecucion = precio;

    if (estadoAlpaca === 'filled' || (ORDEN_MUERTA.includes(estadoAlpaca) && llenado > 0)) {
        aplicarRol(doc, rol, ahora);
    } else if (ORDEN_MUERTA.includes(estadoAlpaca)) {
        rol.estado = 'CANCELADO';
    }

    await doc.save();

    return {
        estado: rol.estado,
        orden_id: rol.orden_id,
        estado_orden: estadoAlpaca,
        corto_nuevo: rol.corto_nuevo,
        debito_acumulado: rol.debito_acumulado,
    };
};

// 1. Analizar (Stateless)
// analizar — VARIABLES: S0 = precio de la acción, r = tasa, vol = volatilidad, q = dividendos,
//   kLeaps / kShort = strikes, vL / vS = vencimientos { fecha, T en años }.
//   Rangos aceptados: r entre −0.1 y 1, vol entre 0 y 5 (500 %), q entre 0 y 1.
export const analizar = (body) => {
    if (!body.ticker || !body.k_leaps || !body.k_short) {
        throw boom.badRequest('Se requieren ticker, k_leaps (strike largo) y k_short (strike corto).');
    }

    const S0 = Number(body.precio_subyacente);
    const r = numeroMercado(body.tasa_libre_riesgo, POR_DEFECTO.tasa, 'tasa_libre_riesgo', { min: -0.1, max: 1, minIncluido: true });
    const vol = numeroMercado(body.volatilidad, POR_DEFECTO.volatilidad, 'volatilidad', { min: 0, max: 5 });
    const q = numeroMercado(body.dividendos, POR_DEFECTO.dividendos, 'dividendos', { min: 0, max: 1, minIncluido: true });
    const kLeaps = Number(body.k_leaps);
    const kShort = Number(body.k_short);

    if (!(S0 > 0) || !Number.isFinite(S0)) throw boom.badRequest('precio_subyacente debe ser mayor que 0.');

    const vL = resolverVencimiento(body.fecha_leaps, body.T_leaps, 'fecha_leaps');
    const vS = resolverVencimiento(body.fecha_short, body.T_short, 'fecha_short');

    if (!(vS.T > 0)) throw boom.badRequest('El vencimiento de la pata corta ya pasó o T_short es inválido.');

    if (!(vL.T > vS.T)) throw boom.badRequest('La LEAPS debe vencer después de la pata corta.');

    // Validación de strikes
    if (!(kLeaps > 0) || !(kShort > 0) || !Number.isFinite(kLeaps) || !Number.isFinite(kShort)) {
        throw boom.badRequest('k_leaps y k_short deben ser números mayores que 0.');
    }

    if (!(kLeaps < kShort)) {
        throw boom.badRequest('k_leaps debe ser menor que k_short.');
    }

    // armarPierna: si mandan la prima de mercado se usa (prima_origen MERCADO); si no, la de Black-Scholes (MODELO).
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

    // débito neto = prima LEAPS − prima corta (lo que pagas al abrir). EJ: LEAPS 40.00 − corta 2.00 = 38.00 por acción = $3,800.
    const debito = piernas[0].prima - piernas[1].prima;

    // Un PMCC se abre por débito neto; un crédito implicaría otra estructura.
    if (!(debito > 0) || !Number.isFinite(debito)) {
        throw boom.badData('Estructura PMCC inválida: el débito neto debe ser positivo. Revisa las primas.');
    }

    // Regla de CLAUDE.md: el ancho debe superar el débito
    const ancho = kShort - kLeaps;

    // REGLA DE SEGURIDAD [Práctica]: ancho > débito. Si te ejercen la corta, cobras el ancho; si el ancho es menor que lo que pagaste, pierdes.
    //   EJ: K_LEAPS 150, K_corta 195 → ancho 45 > débito 38 ✓.
    if (ancho <= debito) {
        throw boom.badData(
            `Estructura inválida: el ancho entre strikes (${r2(ancho)}) debe ser mayor al débito neto (${r2(debito)}).`
        );
    }

    const deltaLeaps = piernas[0].griegas.delta;

    // LEAPS con delta ≥ 0.80 [Práctica]: se mueve casi como 80 acciones; con menos ya no "sustituye" bien a las acciones.
    if (deltaLeaps < DELTA_MIN_LEAPS) {
        throw boom.badData(
            `El LEAPS debe tener delta de ${DELTA_MIN_LEAPS} o más para sustituir a las acciones (este tiene ${r2(deltaLeaps)}). ` +
            'Usa un strike más bajo.'
        );
    }

    const analisis = analisisPMCC({
        S0, kLeaps, kShort, Tleaps: vL.T, Tshort: vS.T, r, vol, q, debito,
        griegasLargo: piernas[0].griegas,
        griegasCorto: piernas[1].griegas,
    });

    const avisos = [
        'Las patas tienen vencimientos distintos: el P/L al vencimiento se mide en el más cercano (' +
        `${vS.fecha}); el valor de la pata larga se estima con el modelo.`,
        'La ganancia máxima y el punto de equilibrio mostrados son estimaciones teóricas al vencimiento corto, NO ganancias garantizadas. Revisar IV, dividendos y posible asignación temprana.',
    ];

    // Regla de CLAUDE.md: el LEAPS vence en más de un año (se avisa; el optimizador busca desde 365 días)
    if (vL.T < 1) {
        avisos.push(`El LEAPS vence en ${Math.round(vL.T * 365)} días: la regla del PMCC pide más de un año.`);
    }

    return {
        ticker: String(body.ticker).toUpperCase(),
        k_leaps: kLeaps,
        k_short: kShort,
        piernas,
        analisis,
        avisos,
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
            tasa_libre_riesgo: body.tasa_libre_riesgo ?? POR_DEFECTO.tasa,
            volatilidad: body.volatilidad ?? POR_DEFECTO.volatilidad,
            dividendos: body.dividendos ?? POR_DEFECTO.dividendos,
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
// ejecutar: si alguna prima salió del MODELO (no del mercado), se detiene: el precio límite podría estar lejos del real.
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
            `Vuelve a guardar la PMCC enviando prima_leaps y prima_short reales de la cadena de ${etiquetaBroker()}.`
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

    const broker = getBroker('alpaca');

    // Candado: si llegan dos peticiones al mismo tiempo, solo una manda la orden; la otra recibe 409.
    // Antes las dos leían BORRADOR y las dos mandaban la orden (dos PMCC reales en Alpaca).
    await apartar(PMCC, doc, { 'broker.orden_id': { $in: [null] } }, `/estrategias/pmcc/${doc._id}/seguimiento`);
    try {
        // Un solo id por PMCC: aunque se repita la petición, Alpaca no acepta una segunda orden con este id
        const clientOrderId = `pmcc-${doc._id}-abrir`;
        const respuesta = await enviarSinDuplicar(broker, { ...ordenMleg(debito, legs), client_order_id: clientOrderId });

        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre: nombreParaGuardar('alpaca'), // /seguimiento y /rolar usan este broker
            orden_id: respuesta.id,
            estado_orden: respuesta.status,
            enviada_en: new Date(),
            client_order_id: clientOrderId,
        };
        await doc.save();

        return { estado: doc.estado, orden_id: respuesta.id, client_order_id: clientOrderId };
    } finally {
        await liberar(PMCC, doc._id);
    }
};

// 4. Seguimiento
export const seguimiento = async (id) => {
    const doc = await cargar(id);

    if (!doc.broker?.orden_id) throw boom.badRequest('No hay orden enviada.');

    // Estados terminales: la orden de APERTURA no se vuelve a consultar. Si la PMCC está ABIERTA y tiene un rol
    // pendiente, se consulta la orden del rol (es lo único que todavía puede cambiar).
    if (ESTADOS_TERMINALES.includes(doc.estado)) {
        const rol = doc.estado === 'ABIERTA' ? await revisarRolPendiente(doc) : null;

        return {
            ...(rol ? { rol } : {}),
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

    const broker = getBrokerDeOrden(doc.broker?.nombre);
    const orden = await broker.consultarOrden(doc.broker.orden_id);

    const estadoAlpaca = String(orden.status ?? '').toLowerCase();

    if (ESTADO_POR_ORDEN[estadoAlpaca]) doc.estado = ESTADO_POR_ORDEN[estadoAlpaca];

    // Si se canceló o expiró pero ya se había llenado algo, queda PARCIAL (no CANCELADA/EXPIRADA)
    const llenado = Number(orden.filled_qty ?? 0);

    if ((estadoAlpaca === 'canceled' || estadoAlpaca === 'expired') && llenado > 0) {
        doc.estado = 'PARCIAL';
    }

    const precio = Number(orden.filled_avg_price);

    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.cantidad_ejecutada = llenado;
    doc.broker.actualizada_en = new Date();

    if (Number.isFinite(precio) && precio > 0) doc.broker.precio_ejecucion = precio;

    await doc.save();

    return { estado: doc.estado, orden_alpaca: orden };
};

// 5. Rolar el call corto (buy_to_close + sell_to_open en una sola mleg)
// rolar: cierra la corta actual (buy_to_close) y vende una nueva (sell_to_open) en UNA sola orden.
export const rolar = async (id, body = {}) => {
    const doc = await cargar(id);

    if (doc.estado !== 'ABIERTA') throw boom.conflict('Solo se puede rolar una PMCC en ABIERTA.');

    const pendiente = rolPendiente(doc);

    if (pendiente) {
        throw boom.conflict(
            `Ya hay un rol pendiente (orden ${pendiente.orden_id}). Consulta GET /estrategias/pmcc/${doc._id}/seguimiento ` +
            'hasta que se llene o se cancele antes de rolar otra vez.'
        );
    }

    // Con el mercado cerrado no se busca ningún contrato: Alpaca deja de cotizar muchos (sin bid/ask) y la orden
    // "day" no se llenaría; antes salía un error de estructura que confundía. Se avisa claro y no se manda nada.
    const horario = mercado.estadoMercado();

    if (!horario.abierto) {
        throw boom.conflict(
            `El mercado está cerrado: ${horario.motivo}. Rola de lunes a viernes entre 9:30 y 16:00 de Nueva York ` +
            '(7:30 a 14:00 en Mazatlán/Tepic). No se buscó ningún contrato ni se mandó orden.'
        );
    }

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
    // Si la PMCC ya se mandó, se rola en el broker donde se abrió
    const broker = doc.broker?.orden_id ? getBrokerDeOrden(doc.broker?.nombre) : getBroker('alpaca');
    const S0 = await resolverSpot({ body, doc, ticker, broker });

    // 1) Costo de recomprar la corta actual: cadena de SU vencimiento (se pide primero porque entra en la regla
    //    ancho > débito de cada candidato).
    const crudoActual = await broker.obtenerCadena(ticker, {
        vencimiento: fechaISO(vencCorto),
        tipo: 'CALL',
    });

    const cortoActual = leerCalls(snapshotsDe(crudoActual)).find((c) => c.occ === pataCorta.simbolo_occ);

    if (!cortoActual) {
        throw boom.badData(
            `No se encontró el corto actual (${pataCorta.simbolo_occ}) en la cadena de su vencimiento.`
        );
    }

    if (!conPrecio(cortoActual)) throw boom.badData('El corto actual no tiene precio válido en la cadena.');

    const costoRecompra = mid(cortoActual);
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

    // 2) Ventana del rol [Práctica: "roll out"]: la corta nueva vence DESPUÉS de la actual.
    //    desde = la fecha más tardía entre (hoy + 30 días) y (vencimiento actual + 1 día)
    //    hasta = la fecha más tardía entre (hoy + 45 días) y (vencimiento actual + 45 días)
    //    EJ: hoy 20-nov, corta actual 24-dic → ventana 25-dic a 7-feb (antes era 20-dic a 4-ene y volvía a
    //    escoger el 24 o 31 de diciembre, con strikes más bajos).
    const vencActual = vencCorto.getTime();
    const desdeRol = new Date(Math.max(Date.now() + VENTANA_CORTO.desde * MS_POR_DIA, vencActual + MS_POR_DIA));
    const hastaRol = new Date(Math.max(Date.now() + VENTANA_CORTO.hasta * MS_POR_DIA, vencActual + VENTANA_CORTO.hasta * MS_POR_DIA));

    const crudoNuevos = await broker.obtenerCadena(ticker, {
        vencimiento_desde: fechaISO(desdeRol),
        vencimiento_hasta: fechaISO(hastaRol),
        tipo: 'CALL',
    });

    const vencLeaps = new Date(pataLeaps.fecha_vencimiento).getTime();
    // Mismo filtro que el optimizador (delta 0.15-0.40, fuera del dinero, spread ≤ 15%) + vence después de la
    // corta actual y antes de la LEAPS. Si empatan en delta, gana el vencimiento más cercano.
    const nuevos = candidatos(leerCalls(snapshotsDe(crudoNuevos)), {
        ...DELTA_CORTO,
        filtroExtra: (c) => {
            const venc = new Date(c.fecha_vencimiento).getTime();

            return c.strike > S0 && venc > vencActual && venc < vencLeaps;
        },
        desempate: (a, b) => new Date(a.fecha_vencimiento).getTime() - new Date(b.fecha_vencimiento).getTime(),
    });

    if (!nuevos.length) {
        throw boom.badData(
            `No hay candidatos para el nuevo corto (delta ${DELTA_CORTO.min}-${DELTA_CORTO.max}, vencimiento entre ` +
            `${fechaISO(desdeRol)} y ${fechaISO(hastaRol)}, después del corto actual, fuera del dinero y antes de la ` +
            'LEAPS); ¿mercado cerrado o vencimiento sin contratos con precio?'
        );
    }

    // 3) De los candidatos (ya ordenados por cercanía a delta 0.30) se toma el PRIMERO que cumpla la regla de
    //    seguridad con el débito acumulado. Antes se tomaba el primero y, si no cumplía, se rechazaba el rol
    //    aunque otro candidato sí la cumpliera.
    //    débito acumulado = débito anterior + recompra de la corta − prima de la corta nueva.
    //    EJ: 38.00 + 3.00 − 2.50 = 38.50 → el ancho (K_corta_nueva − K_LEAPS) debe ser mayor que 38.50.
    // precio_limite (opcional en el body): el neto que TÚ aceptas por acción, con la convención de Alpaca
    //   (negativo = cobras crédito, positivo = pagas débito). EJ: -1.20 = cobrar al menos 1.20.
    //   Si no viene, se usa precioLimiteRol (mitad entre el precio medio y el natural).
    let limiteManual = null;

    if (presente(body.precio_limite)) {
        limiteManual = Number(body.precio_limite);

        if (!Number.isFinite(limiteManual)) {
            throw boom.badRequest('precio_limite debe ser un número (negativo = crédito, positivo = débito).');
        }

        limiteManual = Number(limiteManual.toFixed(2));
    }

    // El débito acumulado se calcula con el precio que de verdad se manda (no con el medio), para que la regla
    // ancho > débito se cumpla aunque la orden se llene en ese límite.
    //   débito acumulado = débito anterior + límite del rol   (límite = recompra − prima nueva, neto)
    const kLeaps = Number(pataLeaps.strike);
    const evaluados = nuevos.map((c) => {
        const limite = limiteManual ?? precioLimiteRol(cortoActual, c);
        const debito = debitoBase + limite;

        return { c, limite, debito, ancho: Number(c.strike) - kLeaps };
    });
    const elegido = evaluados.find((e) => e.ancho > e.debito);

    if (!elegido) {
        const masAlto = evaluados.reduce((m, e) => (e.c.strike > m.c.strike ? e : m), evaluados[0]);

        throw boom.badData(
            `Estructura inválida: ninguno de los ${evaluados.length} candidatos cumple ancho > débito acumulado. ` +
            `El de strike más alto (${r2(masAlto.c.strike)}, vence ${masAlto.c.fecha_vencimiento}) deja un ancho de ` +
            `${r2(masAlto.ancho)} contra un débito acumulado de ${r2(masAlto.debito)}: se necesitaría un strike mayor a ` +
            `${r2(kLeaps + masAlto.debito)}. Débito antes del rol: ${r2(debitoBase)}; recompra del corto actual: ` +
            `${r2(costoRecompra)}; límite del rol: ${r2(masAlto.limite)}.`
        );
    }

    const nuevo = elegido.c;
    const primaNuevoCorto = mid(nuevo);
    const debitoAcumulado = elegido.debito;

    // Candado: dos peticiones de rolar al mismo tiempo no mandan dos órdenes (la otra recibe 409)
    await apartar(
        PMCC, doc, { rolls: { $not: { $elemMatch: { estado: 'PENDIENTE' } } } }, `/estrategias/pmcc/${doc._id}/seguimiento`
    );
    try {
        const clientOrderId = `pmcc-${doc._id}-rolar-${(doc.rolls?.length ?? 0) + 1}`;
        // Igual que ejecutar: positivo = débito, negativo = crédito (convención de Alpaca)
        const respuesta = await enviarSinDuplicar(broker, {
            ...ordenMleg(elegido.limite, [
                { symbol: pataCorta.simbolo_occ, ratio_qty: '1', side: 'buy', position_intent: 'buy_to_close' },
                { symbol: nuevo.occ, ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
            ]),
            client_order_id: clientOrderId,
        });

        // La PMCC NO cambia todavía: la orden puede quedarse sin llenar (time_in_force day) y la cuenta seguiría con
        // el corto viejo. Se guarda el rol como PENDIENTE y se aplica cuando Alpaca confirme el llenado
        // (GET /estrategias/pmcc/:id/seguimiento).
        const cortoAnterior = {
            strike: Number(pataCorta.strike),
            fecha_vencimiento: vencCorto,
            prima_recompra: r4(costoRecompra),
            simbolo_occ: pataCorta.simbolo_occ,
        };
        const cortoNuevo = {
            strike: nuevo.strike,
            fecha_vencimiento: new Date(nuevo.fecha_vencimiento),
            prima: r4(primaNuevoCorto),
            simbolo_occ: nuevo.occ,
            volatilidad: Number(nuevo.iv ?? doc.mercado?.volatilidad ?? POR_DEFECTO.volatilidad),
        };

        if (!Array.isArray(doc.rolls)) doc.rolls = [];

        doc.rolls.push({
            fecha: new Date(),
            estado: 'PENDIENTE',
            corto_anterior: cortoAnterior,
            corto_nuevo: cortoNuevo,
            debito_acumulado: r4(debitoAcumulado),
            precio_limite: elegido.limite,
            precio_subyacente: S0,
            orden_id: respuesta.id,
            client_order_id: clientOrderId,
            estado_orden: String(respuesta.status ?? '').toUpperCase(),
        });

        const rol = doc.rolls[doc.rolls.length - 1];

        // Si Alpaca ya la reporta llena en la misma respuesta, se aplica de una vez
        if (String(respuesta.status ?? '').toLowerCase() === 'filled') aplicarRol(doc, rol);

        await doc.save();

        return {
            estado: doc.estado,
            estado_rol: rol.estado,
            orden_id: respuesta.id,
            precio_limite: elegido.limite,
            corto_anterior: cortoAnterior,
            corto_nuevo: cortoNuevo,
            debito_acumulado: r4(debitoAcumulado),
            mensaje: rol.estado === 'APLICADO'
                ? 'La orden del rol se llenó: la pierna corta ya es el corto nuevo.'
                : 'Orden del rol enviada. La pierna corta cambia cuando la orden se llene; consulta el seguimiento.',
            pmcc: doc,
        };
    } finally {
        await liberar(PMCC, doc._id);
    }
};

// 6. Listar (?ticker=&estado=&limite=&pagina=)
// listar: 50 por página por defecto, máximo 200; skip = (página − 1) × límite.
export const listar = async (query = {}) => {
    const filtro = {};
    if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || 50, 1), 200);
    const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);

    const [total, items] = await Promise.all([
        PMCC.countDocuments(filtro),
        PMCC.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);

    return { total, pagina, limite, items };
};

// 7. Obtener una
export const obtener = async (id) => cargar(id);

// 8. Eliminar: solo si no tiene nada vivo en Alpaca
export const eliminar = async (id) => {
    const doc = await cargar(id);

    if (['ENVIADA', 'PARCIAL', 'ABIERTA'].includes(doc.estado)) {
        throw boom.conflict(`No se puede borrar una PMCC en ${doc.estado}: tiene una orden o posición viva en ${etiquetaBroker(doc.broker?.nombre)}. Ciérrala allá primero.`);
    }

    await doc.deleteOne();

    return doc;
};
