// =====================================================================================================
// ARCHIVO: services/vencimientos.service.js  →  VENCIMIENTOS REALES DE OPCIONES DE UNA EMPRESA
// QUÉ HACE: regresa TODAS las fechas de vencimiento que Alpaca tiene listadas para un ticker (semanales, mensuales y
//   trimestrales) en una ventana de días, con cuántos días faltan y cuántos contratos tiene cada una.
// POR QUÉ: el panel operativo de la PWA solo ofrecía los 5 vencimientos mensuales; con esta lista la persona puede
//   armar el contrato con CUALQUIER vencimiento real (la cadena de esa fecha se pide aparte con /:ticker/vivo).
// Ruta: GET /cadenas-opciones/:ticker/vencimientos?dias=365 (máximo 1 año)
// =====================================================================================================
import boom from '@hapi/boom';
import * as datos from './brokers/alpaca.datos.js';

// ticker: letras y punto (BRK.B), hasta 10 (igual que la cadena en vivo)
const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
const DIA = 86400000;
// MAX_DIAS_CONTRATO = 365 [pedido del profesor]: un contrato armado en el panel dura máximo 1 año. Es el máximo y
// el valor por defecto de la ventana. Mismo valor que DIAS_MAX_CONTRATO de la PWA (pwa/src/lib/vencimientosPanel.ts).
export const MAX_DIAS_CONTRATO = 365;
export const DIAS_POR_DEFECTO = MAX_DIAS_CONTRATO;
export const DIAS_MAX = MAX_DIAS_CONTRATO;
// Caché en memoria de 1 hora por ticker y ventana: las fechas listadas casi no cambian en el día y la lista completa
// puede pedir varias páginas a Alpaca.
const TTL_MS = 60 * 60 * 1000;
const cache = new Map();
export const limpiarCacheVencimientos = () => cache.clear();

const iso = (d) => d.toISOString().slice(0, 10);

// tercer viernes del mes de una fecha 'aaaa-mm-dd' (vencimiento mensual estándar)
const esTercerViernes = (fecha) => {
    const d = new Date(`${fecha}T00:00:00Z`);
    return d.getUTCDay() === 5 && d.getUTCDate() >= 15 && d.getUTCDate() <= 21;
};

/**
 * Cálculo puro: agrupa los contratos de Alpaca por fecha de vencimiento.
 * contratos = [{ expiration_date }], hoy = 'aaaa-mm-dd'. Regresa [{ fecha, dias, tipo, contratos }] ordenado.
 * tipo: MENSUAL (tercer viernes), TRIMESTRAL (fin de marzo/junio/septiembre/diciembre que no es tercer viernes) o SEMANAL.
 */
export const agruparVencimientos = (contratos, hoy) => {
    const cuenta = new Map();
    for (const c of contratos ?? []) {
        const f = String(c?.expiration_date ?? '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(f) && f >= hoy) cuenta.set(f, (cuenta.get(f) ?? 0) + 1);
    }
    return [...cuenta.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([fecha, n]) => {
            const mes = Number(fecha.slice(5, 7));
            const finTrimestre = [3, 6, 9, 12].includes(mes) && Number(fecha.slice(8, 10)) >= 28;
            return {
                fecha,
                dias: Math.round((Date.parse(`${fecha}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / DIA),
                tipo: esTercerViernes(fecha) ? 'MENSUAL' : finTrimestre ? 'TRIMESTRAL' : 'SEMANAL',
                contratos: n,
            };
        });
};

export const obtenerVencimientos = async (ticker, query = {}, ahora = new Date()) => {
    const t = String(ticker ?? '').trim().toUpperCase();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    if (!TICKER_VALIDO.test(t)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    const dias = query.dias == null || query.dias === '' ? DIAS_POR_DEFECTO : Number(query.dias);
    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAX) throw boom.badRequest(`dias debe ser un entero entre 1 y ${DIAS_MAX}.`);

    const desde = iso(ahora);
    const hasta = iso(new Date(ahora.getTime() + dias * DIA));
    const clave = `${t}|${desde}|${dias}`;
    const guardado = cache.get(clave);
    if (guardado && guardado.hasta > Date.now()) return guardado.valor;

    // Solo calls: cada vencimiento lista calls y puts con los mismos strikes, así se pide la mitad de páginas.
    const contratos = await datos.obtenerContratos(t, { desde, hasta, tipo: 'call' });
    const vencimientos = agruparVencimientos(contratos, desde);
    if (!vencimientos.length) throw boom.notFound(`Alpaca no tiene opciones listadas de ${t} entre ${desde} y ${hasta}.`);
    const valor = { ticker: t, desde, hasta, total: vencimientos.length, vencimientos };
    cache.set(clave, { hasta: Date.now() + TTL_MS, valor });
    return valor;
};
