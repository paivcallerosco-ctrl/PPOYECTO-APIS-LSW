// =====================================================================================================
// ARCHIVO: services/sugerirStrikes.service.js  →  SUGERIR STRIKES PARA RATIO SPREAD / BACKSPREAD
// QUÉ HACE: prueba combinaciones de K1 (delta ≈ 0.50, en el dinero) con K2 (delta ≈ 0.25–0.30, fuera del dinero),
//   analiza cada una con el precio medio real y regresa las mejores según un puntaje.
// POR QUÉ ESOS DELTAS [Práctica]: delta 0.50 = strike cerca del precio; delta 0.25–0.30 = el "ala" típica de los spreads
//   (lo bastante lejos para que valga menos, lo bastante cerca para que se pueda mover).
// =====================================================================================================
// Fase 5.1 — Sugerencia de strikes para Ratio Spread / Backspread.
// Con una cadena (Alpaca o Mongo) prueba combinaciones K1 (Δ~0.50) × K2 (Δ~0.25–0.30),
// analiza cada una con el precio medio (bid+ask)/2 y devuelve las N mejores.
import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import { construirPiernasRatio, analizarPosicion } from '../quant/multipierna.js';
import { conMotor, redondear, formatearAnalisis, formatearPiernas } from './multipierna.service.js';
import { aplicarPrimas, esObjeto } from './ratioSpread.service.js';
import { leerOCC } from '../utils/occ.js';
import CadenaOpciones from '../models/CadenaOpciones.js';

// MS_POR_ANIO = 365 × 24 × 60 × 60 × 1000. DELTA_K2_TARGET 0.275 = el punto medio de 0.25 y 0.30.
// MAX_COMBOS_ANALIZAR 40 [Equipo]: 3 candidatos K1 × 5 candidatos K2 = 15 normalmente; 40 es un tope de seguridad.
const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
export const TARGET_DELTA_K1 = 0.50;
export const DELTA_K2_MIN = 0.25;
export const DELTA_K2_MAX = 0.30;
export const DELTA_K2_TARGET = 0.275;
const MAX_COMBOS_ANALIZAR = 40;
const TOP_DEFAULT = 5;
const TOP_MAX = 20;

const presente = (v) => v !== undefined && v !== null && v !== '';
const normalizarTicker = (v) => {
    if (!presente(v)) throw boom.badRequest('ticker es obligatorio.');
    const t = String(v).trim().toUpperCase();
    if (!/^[A-Z0-9.\-]{1,10}$/.test(t)) throw boom.badRequest('ticker no es válido.');
    return t;
};
const calcularT = (fecha) => {
    const d = new Date(fecha);
    if (isNaN(d)) return null;
    return (d.getTime() - Date.now()) / MS_POR_ANIO;
};
// deltaDe: valor absoluto (los puts tienen delta negativa). precioMedio = (bid + ask) / 2; si no hay, la última prima.
export const deltaDe = (c) => {
    const d = c.alpaca?.delta ?? c.delta;
    return d == null ? null : Math.abs(Number(d));
};
export const precioMedio = (c) => {
    if (c.bid != null && c.ask != null) {
        const mid = (Number(c.bid) + Number(c.ask)) / 2;
        if (Number.isFinite(mid) && mid > 0) return mid;
    }
    if (c.prima != null) {
        const p = Number(c.prima);
        if (Number.isFinite(p) && p > 0) return p;
    }
    return null;
};

// Carga contratos normalizados desde Alpaca o desde Mongo
// cargarContratos: de una cadena guardada en Mongo (cadena_id) o de la cadena en vivo del broker.
const cargarContratos = async ({ ticker, tipo, vencimiento, broker, cadena_id }) => {
    if (cadena_id) {
        const doc = await CadenaOpciones.findById(cadena_id).lean();
        if (!doc) throw boom.notFound('No se encontró la cadena de opciones requerida.');
        return doc.contratos
            .filter((c) => c.tipo === tipo)
            .filter((c) => !vencimiento || new Date(c.fecha_vencimiento).toISOString().slice(0, 10) === vencimiento)
            .map((c) => ({
                occ: null,
                strike: Number(c.strike),
                tipo: c.tipo,
                fecha_vencimiento: new Date(c.fecha_vencimiento).toISOString().slice(0, 10),
                bid: c.bid, ask: c.ask, prima: c.prima,
                delta: c.delta, iv: c.iv,
            }));
    }

    const b = getBroker(broker);
    const crudo = await b.obtenerCadena(ticker, { vencimiento, tipo });
    const snapshots = crudo?.snapshots ?? crudo ?? {};
    const out = [];
    for (const [occ, snap] of Object.entries(snapshots)) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        if (meta.tipo !== tipo) continue;
        if (vencimiento && meta.fecha_vencimiento !== vencimiento) continue;
        out.push({
            occ,
            strike: meta.strike,
            tipo: meta.tipo,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid: snap?.latestQuote?.bp,
            ask: snap?.latestQuote?.ap,
            prima: snap?.latestTrade?.p,
            delta: snap?.greeks?.delta,
            iv: snap?.impliedVolatility,
        });
    }
    return out;
};

// Devuelve spot: del body si viene, si no del broker
const obtenerSpot = async ({ ticker, broker, mercado }) => {
    if (mercado && mercado.precio_subyacente != null) return Number(mercado.precio_subyacente);
    const spots = await getBroker(broker).obtenerSpot([ticker]);
    return spots[String(ticker).toUpperCase()] ?? null;
};

// Genera combinaciones K1×K2 según tipo
// generarCombinaciones: los 3 contratos con delta más cercana a 0.50 (K1) × los 5 más cercanos a 0.275 dentro de 0.20–0.35 (K2).
//   Regla: en CALL, K2 > K1 (el ala va arriba); en PUT, K2 < K1 (el ala va abajo).
export const generarCombinaciones = (contratos, tipo) => {
    const conDelta = contratos
        .map((c) => ({ ...c, deltaAbs: deltaDe(c), primaMid: precioMedio(c) }))
        .filter((c) => c.deltaAbs != null && c.primaMid != null);

    if (conDelta.length < 2) return [];

    const k1Cand = [...conDelta]
        .sort((a, b) => Math.abs(a.deltaAbs - TARGET_DELTA_K1) - Math.abs(b.deltaAbs - TARGET_DELTA_K1))
        .slice(0, 3);

    const k2Cand = conDelta
        .filter((c) => c.deltaAbs >= DELTA_K2_MIN - 0.05 && c.deltaAbs <= DELTA_K2_MAX + 0.05)
        .sort((a, b) => Math.abs(a.deltaAbs - DELTA_K2_TARGET) - Math.abs(b.deltaAbs - DELTA_K2_TARGET))
        .slice(0, 5);

    const combos = [];
    for (const k1 of k1Cand) {
        for (const k2 of k2Cand) {
            if (k1.strike === k2.strike) continue;
            if (tipo === 'CALL' && k1.strike >= k2.strike) continue;
            if (tipo === 'PUT' && k1.strike <= k2.strike) continue;
            combos.push({ k1, k2 });
        }
    }
    return combos;
};

// Score: crédito positivo, ganancia ilimitada, pérdida baja, breakevens cerca del spot
// puntuar [Equipo] — FÓRMULA:  score = 10·crédito + 5·(ganancia ilimitada ? 1 : 0) − pérdida_máx / 20 − Σ |breakeven − spot| / spot
//   Premia: cobrar crédito y ganancia sin tope. Castiga: pérdida máxima grande y breakevens lejos del precio.
//   Si no hay pérdida máxima (ilimitada) se usa 50 como castigo fijo.
// EJEMPLO: crédito 0.40, ilimitada, pérdida 6, breakevens a 3 % y 8 % → 4 + 5 − 0.3 − 0.11 = 8.59.
export const puntuar = (analisis, spot) => {
    const credito = Number(analisis.credito_neto) || 0;
    const perdidaMax = analisis.max_perdida != null ? Math.abs(Number(analisis.max_perdida)) : 50;
    const ganaIlim = analisis.ganancia_ilimitada ? 1 : 0;
    let beDist = 0;
    for (const be of (analisis.breakevens || [])) beDist += Math.abs(be - spot) / spot;
    return Number((credito * 10 + ganaIlim * 5 - perdidaMax / 20 - beDist).toFixed(4));
};

// ---------- Servicio principal ----------
export const sugerir = async (body) => {
    if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');

    const ticker = normalizarTicker(body.ticker);
    const tipo = String(body.tipo || 'CALL').trim().toUpperCase();
    if (!['CALL', 'PUT'].includes(tipo)) throw boom.badRequest('tipo debe ser CALL o PUT.');

    const variante = String(body.variante || 'BACKSPREAD').trim().toUpperCase();
    if (!['RATIO', 'BACKSPREAD'].includes(variante)) throw boom.badRequest('variante debe ser RATIO o BACKSPREAD.');

    // ratio por defecto 1:2 (1 corta, 2 largas). top: 5 por defecto, entre 1 y 20.
    const ratio = body.ratio || { corto: 1, largo: 2 };
    const top = Math.min(Math.max(Number(body.top) || TOP_DEFAULT, 1), TOP_MAX);
    const broker = body.broker || 'alpaca';

    // 1) Cargar contratos
    const contratos = await cargarContratos({
        ticker, tipo, vencimiento: body.vencimiento, broker, cadena_id: body.cadena_id,
    });
    if (contratos.length < 2) {
        throw boom.badRequest('La cadena tiene menos de 2 contratos con delta y precio disponibles.');
    }

    // 2) Vencimiento y T (si no viene, se infiere el más cercano futuro)
    let vencimiento = body.vencimiento;
    if (!vencimiento) {
        //Saca las fechas de los contratos, deja solo las futuras y los ordena.
        const futuros = contratos
            .map((c) => c.fecha_vencimiento)
            .filter((f) => calcularT(f) > 0)
            .sort();
        if (futuros.length === 0) throw boom.badRequest('No hay vencimientos futuros en la cadena.');
        //Si no hay fechas futuras se queda con la primera
        vencimiento = futuros[0];
    }
    const T = calcularT(vencimiento);
    //Si t no es mayor que 0 osea fecha pasada
    if (!(T > 0)) throw boom.badRequest(`El vencimiento ${vencimiento} no es futuro.`);

    // 3) Spot y mercado, obtiene el precio de la acción y la tasa
    const spot = await obtenerSpot({ ticker, broker, mercado: body.mercado });
    if (!spot) throw boom.badRequest('No se pudo obtener el precio spot del subyacente.');
    //Y evita un error si no mandasre mercado, en vez de fallar queda vacio, yy en caso contrario pone por defecto 5%
    const r = Number(body.mercado?.tasa_libre_riesgo ?? 0.05); //obtiene ela tasa libre de riesgo y la guarda en r.
    if (!Number.isFinite(r)) throw boom.badRequest('mercado.tasa_libre_riesgo debe ser numérico.');

    // 4) Combinaciones 

    const combos = generarCombinaciones(contratos.filter((c) => c.fecha_vencimiento === vencimiento), tipo);
    //De todos los contratos de la cadena se queda con solo lo que vencen en la fecha elegida anteriormente.
    if (combos.length === 0) {
        throw boom.badRequest('No se encontraron combinaciones válidas con K1(Δ≈0.50) y K2(Δ≈0.25–0.30) para ese vencimiento.');
    }

    // 5) Analizar cada combinación con precio medio
    const resultados = combos.slice(0, MAX_COMBOS_ANALIZAR).map((combo) => {
        let analisis;
        try {
            const piernas = construirPiernasRatio({
                variante, tipo, k1: combo.k1.strike, k2: combo.k2.strike, ratio,
            });
            aplicarPrimas(piernas, { k1: combo.k1.primaMid, k2: combo.k2.primaMid });
            // σ = IV del contrato K1 (o K2); si ninguno trae, 0.30 (30 %) [Equipo] como volatilidad típica de una acción grande.
            const sigma = Number((combo.k1.iv ?? combo.k2.iv) ?? 0.30) || 0.30;
            const mercado = {
                precio_subyacente: spot,
                T,
                tasa_libre_riesgo: r,
                volatilidad: sigma,
            };
            analisis = conMotor(() => analizarPosicion(piernas, mercado));
        } catch {
            return null;
        }

        return {
            k1: { strike: combo.k1.strike, delta: redondear(combo.k1.deltaAbs, 6), prima: redondear(combo.k1.primaMid), occ: combo.k1.occ },
            k2: { strike: combo.k2.strike, delta: redondear(combo.k2.deltaAbs, 6), prima: redondear(combo.k2.primaMid), occ: combo.k2.occ },
            analisis: formatearAnalisis(analisis),
            piernas: formatearPiernas(analisis.piernas),
            score: puntuar(analisis, spot),
        };
    }).filter(Boolean);

    if (resultados.length === 0) {
        throw boom.badRequest('Ninguna combinación pasó el análisis. Revisa los deltas o el mercado.');
    }

    resultados.sort((a, b) => b.score - a.score);
    const top5 = resultados.slice(0, top).map((r, i) => ({ rank: i + 1, ...r }));

    return {
        ticker, tipo, variante,
        ratio: { corto: Number(ratio.corto) || 1, largo: Number(ratio.largo) || 2 },
        vencimiento,
        fuente: body.cadena_id ? 'mongo' : broker,
        precio_spot: redondear(spot, 4),
        T: redondear(T, 6),
        tasa_libre_riesgo: r,
        filtros: {
            delta_k1_objetivo: TARGET_DELTA_K1,
            delta_k2_rango: [DELTA_K2_MIN, DELTA_K2_MAX],
            max_combinaciones_analizadas: MAX_COMBOS_ANALIZAR,
        },
        total_combinaciones: combos.length,
        candidatos: top5,
        nota: 'Score = 10·crédito + 5·(ganancia_ilimitada) − pérdida_máx/20 − Σ|BE−spot|/spot. Ajustable en sugerirStrikes.service.js.',
    };
};
