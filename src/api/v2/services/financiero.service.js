// =====================================================================================================
// ARCHIVO: services/financiero.service.js  →  SALUD FINANCIERA DE UNA EMPRESA (SEC EDGAR)
// QUÉ HACE: baja los reportes anuales oficiales (10-K) que la empresa entrega a la SEC y calcula:
//   capitalización, P/E, deuda/EBITDA, Altman Z, Piotroski F-score, crecimiento de ingresos y margen operativo.
// POR QUÉ: son datos REALES y gratis (la SEC los publica en formato XBRL); no dependemos de un proveedor de pago.
// GLOSARIO: 10-K = reporte anual auditado; XBRL = el mismo reporte en datos que una computadora puede leer;
//   CIK = número de registro de la empresa en la SEC; us-gaap = nombres oficiales de cada cuenta contable.
// =====================================================================================================
// Datos financieros de una empresa con sus reportes REALES a la SEC (EDGAR, XBRL "companyfacts") + precio de Alpaca:
// capitalización, P/E, deuda/EBITDA, Altman Z, Piotroski F-score, crecimiento de ingresos y margen operativo.
// - La SEC exige un User-Agent con contacto: se lee de SEC_USER_AGENT (.env). Sin él → 503 con mensaje claro.
// - Las series anuales (10-K) se guardan 24 h en Mongo (colección financiero_cache); lo que depende del precio
//   (capitalización, P/E, Altman Z) se recalcula en cada consulta con el precio actual.
import boom from '@hapi/boom';
import mongoose from 'mongoose';
import config from '../../../config/config.js';
import FinancieroCache from '../models/FinancieroCache.js';
import { etiquetaBroker, getBroker } from './brokers/index.js';

const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
// TTL_MS = 24 × 60 × 60 × 1000 = 1 día [Equipo]: los 10-K salen una vez al año; con refrescar 1 vez al día sobra.
// r2 = redondea a 2 decimales (× 100 ÷ 100); r4 = a 4 decimales (× 10,000 ÷ 10,000), para porcentajes como 0.0523.
const TTL_MS = 24 * 60 * 60 * 1000;
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);

// Conceptos XBRL (us-gaap) que se buscan, en orden de preferencia
// CONCEPTOS: para cada dato, los nombres us-gaap posibles EN ORDEN (cada empresa usa uno distinto; se toma el primero que exista).
const CONCEPTOS = {
    ingresos: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet'],
    costo_ventas: ['CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold'],
    utilidad_bruta: ['GrossProfit'],
    utilidad_operativa: ['OperatingIncomeLoss'],
    utilidad_neta: ['NetIncomeLoss', 'ProfitLoss'],
    depreciacion: ['DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAndAmortization', 'Depreciation'],
    flujo_operativo: ['NetCashProvidedByUsedInOperatingActivities'],
    activos: ['Assets'],
    activos_circulantes: ['AssetsCurrent'],
    pasivos: ['Liabilities'],
    pasivos_circulantes: ['LiabilitiesCurrent'],
    capital: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
    utilidades_retenidas: ['RetainedEarningsAccumulatedDeficit'],
    deuda_largo_plazo: ['LongTermDebtNoncurrent', 'LongTermDebt', 'LongTermDebtAndCapitalLeaseObligations'],
    deuda_corto_plazo: ['LongTermDebtCurrent', 'DebtCurrent', 'ShortTermBorrowings'],
    acciones_diluidas: ['WeightedAverageNumberOfDilutedSharesOutstanding'],
    utilidad_por_accion: ['EarningsPerShareDiluted'],
};
// DE_FLUJO: datos que se acumulan en el año (ventas, utilidad, flujo). Los demás son de BALANCE (una foto al cierre).
const DE_FLUJO = new Set(['ingresos', 'costo_ventas', 'utilidad_bruta', 'utilidad_operativa', 'utilidad_neta', 'depreciacion', 'flujo_operativo', 'acciones_diluidas', 'utilidad_por_accion']);

/**
 * Series anuales (formulario 10-K, año fiscal completo) de un concepto: { 'AAAA-MM-DD' (fin del año fiscal): valor }.
 * Para conceptos de flujo exige periodos de ~1 año; para los de balance usa el valor al cierre. Si un mismo cierre se
 * reportó varias veces (reexpresiones), gana el reporte más reciente.
 */
// serieAnual: para un concepto saca { fecha de cierre: valor } solo de reportes 10-K.
//   Si es de flujo exige que el periodo dure entre 350 y 380 días (≈ 1 año; 365 ± 15 por años fiscales de 52/53 semanas).
//   Si un año se reportó dos veces (corrección), gana el reporte más reciente (filed).
export const serieAnual = (facts, nombres, flujo) => {
    const gaap = facts?.facts?.['us-gaap'] ?? {};
    for (const nombre of nombres) {
        const unidades = gaap[nombre]?.units;
        if (!unidades) continue;
        const valores = unidades.USD ?? unidades['USD/shares'] ?? unidades.shares ?? Object.values(unidades)[0] ?? [];
        const porCierre = {};
        for (const v of valores) {
            if (v.form !== '10-K' && v.form !== '10-K/A') continue;
            if (flujo) {
                if (!v.start) continue;
                // días = (fin − inicio) en ms / 86,400,000 ms por día.
                const dias = (Date.parse(v.end) - Date.parse(v.start)) / 86400000;
                if (dias < 350 || dias > 380) continue;
            }
            const previo = porCierre[v.end];
            if (!previo || String(v.filed) > String(previo.filed)) porCierre[v.end] = v;
        }
        const cierres = Object.keys(porCierre);
        if (cierres.length) return Object.fromEntries(cierres.map((c) => [c, Number(porCierre[c].val)]));
    }
    return {};
};

/** Acciones en circulación más recientes (portada del reporte, dei:EntityCommonStockSharesOutstanding). */
// accionesEnCirculacion: el número de acciones de la portada del reporte más reciente (dei = datos de la empresa).
export const accionesEnCirculacion = (facts) => {
    const v = facts?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
    const ult = [...v].sort((a, b) => String(a.end).localeCompare(String(b.end)) || String(a.filed).localeCompare(String(b.filed))).pop();
    return ult ? Number(ult.val) : null;
};

/** Extrae los 3 últimos años fiscales con todos los conceptos (lo que se guarda en caché). */
// extraerAnuales: arma una fila por año fiscal (los 3 más recientes) con todos los conceptos. Esto es lo que se guarda en Mongo.
export const extraerAnuales = (facts) => {
    const series = Object.fromEntries(Object.entries(CONCEPTOS).map(([k, nombres]) => [k, serieAnual(facts, nombres, DE_FLUJO.has(k))]));
    // Años fiscales: los cierres con ingresos o utilidad neta, del más reciente al más viejo
    const cierres = [...new Set([...Object.keys(series.ingresos), ...Object.keys(series.utilidad_neta)])].sort().reverse().slice(0, 3);
    const anios = cierres.map((fin) => {
        const fila = { fin };
        for (const k of Object.keys(CONCEPTOS)) fila[k] = series[k][fin] ?? null;
        return fila;
    });
    return { empresa: facts?.entityName ?? null, anios, acciones: accionesEnCirculacion(facts) };
};

// div = a / b, pero null si falta algún dato o si b = 0 (para no dividir entre cero).
// deuda = deuda de largo plazo + deuda de corto plazo.
// pasivos = los reportados, o si no vienen: activos − capital (porque activos = pasivos + capital).
// brutos = utilidad bruta, o si no viene: ingresos − costo de ventas.
const div = (a, b) => (a == null || b == null || b === 0 ? null : a / b);
const deuda = (y) => (y.deuda_largo_plazo == null && y.deuda_corto_plazo == null ? null : (y.deuda_largo_plazo ?? 0) + (y.deuda_corto_plazo ?? 0));
const pasivos = (y) => y.pasivos ?? (y.activos != null && y.capital != null ? y.activos - y.capital : null);
const brutos = (y) => y.utilidad_bruta ?? (y.ingresos != null && y.costo_ventas != null ? y.ingresos - y.costo_ventas : null);

/** Piotroski F-score (9 criterios, 1 punto cada uno). Con datos faltantes el criterio queda en null y no suma. */
// [Piotroski 2000] F-score: 9 preguntas de sí/no, 1 punto cada una (0 = muy débil, 9 = muy sana). t = este año, p = año anterior.
//   Rentabilidad: 1) ROA > 0   2) flujo operativo > 0   3) ROA subió   4) flujo operativo > utilidad neta (ganancias "de verdad")
//   Deuda/liquidez: 5) apalancamiento bajó   6) liquidez subió   7) no emitió más acciones
//   Eficiencia: 8) margen bruto subió   9) rotación de activos subió
// FÓRMULAS: ROA = utilidad neta / activos; apalancamiento = deuda / activos; liquidez = activo circulante / pasivo circulante;
//   margen bruto = utilidad bruta / ingresos; rotación = ingresos / activos.
// EJEMPLO: WMT dio 7/9 en nuestras pruebas.
export const piotroski = (t, p) => {
    const roa = (y) => div(y.utilidad_neta, y.activos);
    const apalanc = (y) => div(deuda(y) ?? 0, y.activos);
    const liquidez = (y) => div(y.activos_circulantes, y.pasivos_circulantes);
    const margen = (y) => div(brutos(y), y.ingresos);
    const rotacion = (y) => div(y.ingresos, y.activos);
    const cmp = (a, b, f) => (a == null || b == null ? null : f(a, b));
    const criterios = {
        roa_positivo: roa(t) == null ? null : roa(t) > 0,
        flujo_operativo_positivo: t.flujo_operativo == null ? null : t.flujo_operativo > 0,
        roa_mejora: p ? cmp(roa(t), roa(p), (a, b) => a > b) : null,
        flujo_mayor_que_utilidad: cmp(t.flujo_operativo, t.utilidad_neta, (a, b) => a > b),
        menos_deuda: p ? cmp(apalanc(t), apalanc(p), (a, b) => a < b) : null,
        mejor_liquidez: p ? cmp(liquidez(t), liquidez(p), (a, b) => a > b) : null,
        sin_dilucion: p ? cmp(t.acciones_diluidas, p.acciones_diluidas, (a, b) => a <= b) : null,
        mejor_margen_bruto: p ? cmp(margen(t), margen(p), (a, b) => a > b) : null,
        mejor_rotacion: p ? cmp(rotacion(t), rotacion(p), (a, b) => a > b) : null,
    };
    // evaluados = cuántos criterios sí se pudieron revisar (si falta un dato, ese criterio no cuenta ni a favor ni en contra).
    const evaluados = Object.values(criterios).filter((v) => v != null).length;
    return { puntaje: Object.values(criterios).filter((v) => v === true).length, evaluados, criterios };
};

/** Altman Z original (empresas públicas): 1.2·X1 + 1.4·X2 + 3.3·X3 + 0.6·X4 + 1.0·X5. null si falta un dato. */
// [Altman 1968] Z-score para empresas públicas (mide riesgo de quiebra):
//   Z = 1.2·X1 + 1.4·X2 + 3.3·X3 + 0.6·X4 + 1.0·X5   (los pesos salen del estudio original de Altman)
//   X1 = capital de trabajo / activos       (capital de trabajo = activo circulante − pasivo circulante)
//   X2 = utilidades retenidas / activos     X3 = utilidad operativa (EBIT) / activos
//   X4 = valor de mercado / pasivos totales X5 = ingresos / activos
// VARIABLES: ta = total de activos, tl = total de pasivos, capMercado = precio × acciones.
export const altmanZ = (y, capMercado) => {
    const ta = y.activos;
    const tl = pasivos(y);
    const capTrabajo = y.activos_circulantes != null && y.pasivos_circulantes != null ? y.activos_circulantes - y.pasivos_circulantes : null;
    const partes = [capTrabajo, y.utilidades_retenidas, y.utilidad_operativa, capMercado, y.ingresos, ta, tl];
    if (partes.some((v) => v == null) || !ta || !tl) return null;
    return 1.2 * (capTrabajo / ta) + 1.4 * (y.utilidades_retenidas / ta) + 3.3 * (y.utilidad_operativa / ta) + 0.6 * (capMercado / tl) + 1.0 * (y.ingresos / ta);
};

/** Todas las métricas con las series anuales y el precio actual. */
// calcularMetricas: t = año más reciente, p = año anterior.
export const calcularMetricas = (anuales, precio) => {
    const [t, p] = anuales.anios;
    if (!t) return null;
    const acciones = anuales.acciones ?? t.acciones_diluidas;
    // capitalización = precio × acciones. Ej. $95 × 8,000 millones = $760 mil millones.
    const cap = precio != null && acciones ? precio * acciones : null;
    // EBITDA = utilidad operativa + depreciación (ganancia antes de intereses, impuestos, depreciación y amortización).
    // eps (utilidad por acción) = la reportada, o utilidad neta / acciones diluidas.
    const ebitda = t.utilidad_operativa != null ? t.utilidad_operativa + (t.depreciacion ?? 0) : null;
    const eps = t.utilidad_por_accion ?? div(t.utilidad_neta, t.acciones_diluidas);
    const z = altmanZ(t, cap);
    const pio = piotroski(t, p);
    return {
        cap_mercado: r2(cap),
        // P/E = precio / utilidad por acción (cuántos años de utilidades pagas). Solo si eps > 0 (con pérdidas no tiene sentido).
        pe: precio != null && eps != null && eps > 0 ? r2(precio / eps) : null,
        utilidad_por_accion: r2(eps),
        // deuda / EBITDA = cuántos años de EBITDA tardaría en pagar su deuda (menos de 3 se considera sano).
        deuda_ebitda: ebitda != null && ebitda > 0 && deuda(t) != null ? r2(deuda(t) / ebitda) : null,
        altman_z: r2(z),
        // Zonas de Altman: Z < 1.81 = RIESGO de quiebra; Z > 2.99 = SEGURA; en medio = GRIS (zona de duda).
        altman_zona: z == null ? null : z < 1.81 ? 'RIESGO' : z > 2.99 ? 'SEGURA' : 'GRIS',
        piotroski: pio.puntaje,
        piotroski_evaluados: pio.evaluados,
        piotroski_criterios: pio.criterios,
        // crecimiento = ingresos este año / ingresos año pasado − 1. Ej. 680 / 648 − 1 = 0.0494 = 4.94 %.
        // margen operativo = utilidad operativa / ingresos.
        crec_ingresos: p && t.ingresos != null && p.ingresos ? r4(t.ingresos / p.ingresos - 1) : null,
        margen_operativo: r4(div(t.utilidad_operativa, t.ingresos)),
        fecha_reporte: t.fin,
    };
};

// ---------- SEC EDGAR ----------
// La SEC exige un User-Agent con nombre y correo (sus reglas de "fair access"); sin él responde 403. Se lee de SEC_USER_AGENT.
const agenteSec = () => {
    const ua = String(process.env.SEC_USER_AGENT ?? '').trim();
    if (!ua) {
        throw boom.serverUnavailable('Falta SEC_USER_AGENT en el .env (la SEC pide un nombre y un correo de contacto, ej. "Balines contacto@correo.com").');
    }
    return ua;
};

const pedirSec = async (url) => {
    let res;
    try {
        res = await fetch(url, { headers: { 'User-Agent': agenteSec(), Accept: 'application/json' }, signal: AbortSignal.timeout(config.ALPACA_TIMEOUT_MS) });
    } catch (error) {
        if (error.isBoom) throw error;
        throw boom.badGateway(`No se pudo consultar la SEC: ${error.message}`);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw boom.badGateway(`La SEC respondió HTTP ${res.status}${res.status === 403 ? ' (revisa SEC_USER_AGENT: debe llevar un correo de contacto)' : ''}.`);
    return res.json();
};

let mapaCik = null;
let mapaCikHasta = 0;
// cikDe: la SEC publica una lista ticker → CIK. Se baja una vez al día y se guarda en memoria.
//   padStart(10, '0') = el CIK siempre lleva 10 dígitos (ej. 104169 → 0000104169). BRK.B se busca como BRK-B.
const cikDe = async (ticker) => {
    if (!mapaCik || Date.now() > mapaCikHasta) {
        const data = await pedirSec('https://www.sec.gov/files/company_tickers.json');
        mapaCik = new Map(Object.values(data ?? {}).map((e) => [String(e.ticker).toUpperCase(), String(e.cik_str).padStart(10, '0')]));
        mapaCikHasta = Date.now() + TTL_MS;
    }
    return mapaCik.get(ticker.replace('.', '-')) ?? mapaCik.get(ticker) ?? null;
};

// readyState 1 = Mongo conectado. Si no hay Mongo, simplemente no se usa la caché.
const mongoListo = () => mongoose.connection.readyState === 1;

// anualesDe: 1) si hay copia en Mongo de hace menos de 24 h, la usa; 2) si no, la baja de la SEC y la guarda (upsert = crea o actualiza).
const anualesDe = async (ticker) => {
    if (mongoListo()) {
        const c = await FinancieroCache.findOne({ ticker }).lean().catch(() => null);
        if (c && Date.now() - new Date(c.actualizado).getTime() < TTL_MS) return { ...c.datos, cache: true };
    }
    const cik = await cikDe(ticker);
    if (!cik) throw boom.notFound(`La SEC no tiene registrada la empresa ${ticker} (solo empresas que reportan en EE. UU.).`);
    const facts = await pedirSec(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`);
    if (!facts) throw boom.notFound(`La SEC no tiene reportes XBRL de ${ticker}.`);
    const datos = { cik, ...extraerAnuales(facts) };
    if (mongoListo()) {
        await FinancieroCache.updateOne({ ticker }, { $set: { ticker, datos, actualizado: new Date() } }, { upsert: true }).catch(() => {});
    }
    return { ...datos, cache: false };
};

// GET /financiero?ticker=WMT
// obtenerFinanciero: pide al mismo tiempo los reportes (SEC) y el precio (broker), y calcula las métricas con el precio de HOY.
export const obtenerFinanciero = async (query = {}) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=WMT).');
    if (!TICKER_VALIDO.test(ticker)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    agenteSec();
    const [anuales, spots] = await Promise.all([
        anualesDe(ticker),
        getBroker('alpaca').obtenerSpot([ticker]).catch(() => ({})),
    ]);
    const precio = spots?.[ticker] ?? null;
    const metricas = calcularMetricas(anuales, precio);
    if (!metricas) throw boom.notFound(`No hay reportes anuales (10-K) de ${ticker} en la SEC.`);
    return {
        ticker,
        empresa: anuales.empresa,
        precio,
        ...metricas,
        anios_fiscales: anuales.anios.map((a) => a.fin),
        fuente: `SEC EDGAR (10-K) + precio de ${etiquetaBroker()}`,
        desde_cache: anuales.cache,
    };
};
