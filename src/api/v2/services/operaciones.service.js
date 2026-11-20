// =====================================================================================================
// ARCHIVO: services/operaciones.service.js  →  OPERACIONES INDIVIDUALES (TRADES) DE LA ACCIÓN Y DE LOS CONTRATOS
// QUÉ HACE: lee cada operación del día (no solo el volumen total) para dar razones más finas de la actividad inusual:
//   · Acción: cuántas operaciones fueron "odd lots" (menos de 100 acciones; Alpaca las marca con la condición "I")
//     y cuántos bloques de 10,000 acciones o más hubo.
//   · Contratos marcados como inusuales (máx. 15): la operación más grande, bloques (una sola operación grande) y
//     sweeps (la misma orden repartida en varias bolsas en el mismo segundo).
// POR QUÉ: el profesor pidió el detalle exacto de por qué se marcó un call o un put (ej. operaciones que no son de
//   100 acciones). Datos: Alpaca Data API, feed SIP de acciones (15 min de retraso en el plan gratuito) e historial
//   de operaciones de opciones (feed indicativo; OPRA en vivo es de pago).
// Ruta: GET /opciones/operaciones?ticker=TSLA&contratos=TSLA261218C00400000,...
// =====================================================================================================
import boom from '@hapi/boom';
import * as datos from './brokers/alpaca.datos.js';
import { leerOCC } from '../utils/occ.js';

const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
// LOTE_REDONDO = 100 acciones [Estándar: lote redondo de la bolsa; menos de 100 = odd lot].
export const LOTE_REDONDO = 100;
// BLOQUE_ACCIONES = 10,000 acciones en una sola operación [Estándar: definición usual de "block trade" en bolsa].
export const BLOQUE_ACCIONES = 10000;
// BLOQUE_OPCION = 100 contratos en una sola operación [Equipo: 100 contratos = 10,000 acciones, el mismo tamaño que
// un bloque de acciones].
export const BLOQUE_OPCION = 100;
// SWEEP_BOLSAS = 3 [Equipo]: la misma orden ejecutada en 3 o más bolsas distintas dentro del mismo segundo.
export const SWEEP_BOLSAS = 3;
// MAX_CONTRATOS = 15 [Equipo]: los mismos que regresa /actividad-inusual (cuida el límite de peticiones de Alpaca).
export const MAX_CONTRATOS = 15;
// MUESTRA_MIN = 60 [Equipo]: las acciones muy líquidas tienen cientos de miles de operaciones al día; se toma la
// última hora de la sesión como muestra (máximo 30,000 operaciones).
export const MUESTRA_MIN = 60;
// El plan gratuito no da los últimos 15 minutos del feed SIP.
export const RETRASO_MIN = 15;
const TTL_MS = 5 * 60 * 1000;
const cache = new Map();
export const limpiarCacheOperaciones = () => cache.clear();

const r1 = (x) => Math.round(x * 10) / 10;
const miles = (x) => Math.round(x).toLocaleString('en-US');

const FMT_NY = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', weekday: 'short', timeZoneName: 'shortOffset',
});
const partesNY = (d) => {
    const p = Object.fromEntries(FMT_NY.formatToParts(d).map((x) => [x.type, x.value]));
    const off = Number((p.timeZoneName.match(/GMT([+-]\d+)/) ?? [])[1] ?? -5);
    return { fecha: `${p.year}-${p.month}-${p.day}`, minutos: Number(p.hour) * 60 + Number(p.minute), dia: p.weekday, off };
};
// Instante UTC de una hora de Nueva York (fecha 'aaaa-mm-dd', minutos desde medianoche, desfase GMT de ese día)
const instanteNY = (fecha, minutos, off) => new Date(Date.parse(`${fecha}T00:00:00Z`) + (minutos - off * 60) * 60000);

/**
 * Ventana de la sesión regular más reciente que ya empezó: de 9:30 NY a min(16:00 NY, ahora − 15 min).
 * Antes de las 9:30 o en fin de semana usa el día hábil anterior. (Un feriado simplemente no trae operaciones.)
 */
export const ventanaSesion = (ahora = new Date()) => {
    let d = new Date(ahora);
    for (let k = 0; k < 7; k++) {
        const p = partesNY(d);
        const habil = !['Sat', 'Sun'].includes(p.dia);
        const empezo = k > 0 || p.minutos >= 570 + RETRASO_MIN;
        if (habil && empezo) {
            const inicio = instanteNY(p.fecha, 570, p.off);
            const cierre = instanteNY(p.fecha, 960, p.off);
            const fin = new Date(Math.min(cierre.getTime(), ahora.getTime() - RETRASO_MIN * 60000));
            return { fecha: p.fecha, inicio: inicio.toISOString(), fin: fin.toISOString() };
        }
        d = new Date(d.getTime() - 86400000);
    }
    throw boom.badImplementation('No se encontró una sesión reciente.');
};

/** Cálculo puro de las operaciones de la acción: odd lots (< 100 acciones o condición "I") y bloques. */
export const analizarAcciones = (trades) => {
    let acciones = 0;
    let oddOps = 0;
    let oddAcc = 0;
    let bloques = 0;
    let mayor = 0;
    for (const t of trades ?? []) {
        const s = Number(t.s) || 0;
        acciones += s;
        mayor = Math.max(mayor, s);
        if (s < LOTE_REDONDO || (Array.isArray(t.c) && t.c.includes('I'))) { oddOps++; oddAcc += s; }
        if (s >= BLOQUE_ACCIONES) bloques++;
    }
    const n = (trades ?? []).length;
    return {
        operaciones: n,
        acciones,
        odd_lots: oddOps,
        pct_operaciones_odd: n ? r1((oddOps / n) * 100) : null,
        pct_acciones_odd: acciones ? r1((oddAcc / acciones) * 100) : null,
        bloques,
        mayor,
    };
};

/** Cálculo puro de las operaciones de un contrato: operación más grande, bloques y sweeps, con sus razones. */
export const analizarContrato = (trades) => {
    const lista = trades ?? [];
    let contratos = 0;
    let mayor = 0;
    let bloques = 0;
    const porSegundo = new Map();
    for (const t of lista) {
        const s = Number(t.s) || 0;
        contratos += s;
        mayor = Math.max(mayor, s);
        if (s >= BLOQUE_OPCION) bloques++;
        const seg = String(t.t ?? '').slice(0, 19);
        if (!porSegundo.has(seg)) porSegundo.set(seg, new Set());
        porSegundo.get(seg).add(t.x);
    }
    const sweeps = [...porSegundo.values()].filter((b) => b.size >= SWEEP_BOLSAS).length;
    const razones_detalle = [];
    if (bloques) {
        razones_detalle.push({
            texto: `bloque: ${bloques === 1 ? 'una operación' : `${bloques} operaciones`} de ${BLOQUE_OPCION}+ contratos (la mayor, ${miles(mayor)})`,
            fuente: 'EQUIPO',
            regla: `Bloque = UNA sola operación de ${BLOQUE_OPCION} contratos o más (= ${miles(BLOQUE_OPCION * 100)} acciones, el tamaño de un bloque de acciones). Calibración del equipo.`,
        });
    }
    if (sweeps) {
        razones_detalle.push({
            texto: `sweep: ${sweeps} ${sweeps === 1 ? 'vez' : 'veces'} la orden se repartió en ${SWEEP_BOLSAS}+ bolsas en el mismo segundo`,
            fuente: 'ESTANDAR',
            regla: `Sweep = una orden grande que "barre" varias bolsas al mismo tiempo para llenarse rápido (definición usual del mercado). El corte de ${SWEEP_BOLSAS} bolsas en el mismo segundo es del equipo.`,
        });
    }
    return { operaciones: lista.length, contratos, mayor, bloques, sweeps, razones_detalle };
};

// GET /opciones/operaciones?ticker=TSLA&contratos=OCC1,OCC2
export const obtenerOperaciones = async (query = {}, ahora = new Date()) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=TSLA).');
    if (!TICKER_VALIDO.test(ticker)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    const contratos = String(query.contratos ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    if (contratos.length > MAX_CONTRATOS) throw boom.badRequest(`Máximo ${MAX_CONTRATOS} contratos por consulta.`);
    for (const occ of contratos) {
        let meta;
        try { meta = leerOCC(occ); } catch { throw boom.badRequest(`Símbolo OCC inválido: ${occ}`); }
        if (meta.ticker !== ticker) throw boom.badRequest(`El contrato ${occ} no es de ${ticker}.`);
    }
    const ventana = ventanaSesion(ahora);
    const clave = `${ticker}|${[...contratos].sort().join(',')}|${ventana.fecha}`;
    const guardado = cache.get(clave);
    if (guardado && guardado.hasta > Date.now()) return guardado.valor;

    // Muestra de la acción: la última hora de la ventana
    const inicioMuestra = new Date(Math.max(Date.parse(ventana.inicio), Date.parse(ventana.fin) - MUESTRA_MIN * 60000)).toISOString();
    const [acc, ops] = await Promise.all([
        datos.obtenerTradesAccion(ticker, { inicio: inicioMuestra, fin: ventana.fin }),
        contratos.length ? datos.obtenerTradesOpciones(contratos, { inicio: ventana.inicio, fin: ventana.fin }) : Promise.resolve({}),
    ]);
    const valor = {
        ticker,
        sesion: ventana.fecha,
        ventana: { inicio: ventana.inicio, fin: ventana.fin },
        nota: `Operaciones de Alpaca (feed SIP con ${RETRASO_MIN} min de retraso). Acción: muestra de los últimos ${MUESTRA_MIN} min de la sesión${acc.completo ? '' : ' (recortada a 30,000 operaciones)'}.`,
        accion: { ...analizarAcciones(acc.trades), muestra_min: MUESTRA_MIN, completa: acc.completo },
        contratos: Object.fromEntries(contratos.map((occ) => [occ, analizarContrato(ops[occ])])),
    };
    cache.set(clave, { hasta: Date.now() + TTL_MS, valor });
    return valor;
};
