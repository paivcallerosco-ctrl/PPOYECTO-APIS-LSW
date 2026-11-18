// =====================================================================================================
// ARCHIVO: services/mapaMercado.service.js  →  MAPA DE CALOR DEL MERCADO (ESTILO FINVIZ)
// QUÉ HACE: para ~150 empresas calcula precio, cambio de 1 día / 1 semana / 1 mes y volumen en dólares, y las agrupa por sector.
// POR QUÉ: de un vistazo se ve qué sectores suben (verde) y cuáles bajan (rojo); el tamaño del cuadro = cuánto dinero se mueve.
// =====================================================================================================
// GET /mercado/mapa: "cómo va el mercado" para el mapa de calor de la PWA (estilo Finviz).
// Universo: las TAMANO_MAPA acciones con opciones más negociadas en Alpaca (el mismo universo automático de las
// recomendaciones, ver universo.service.js) + las empresas dadas de alta en la base (underlyings).
// Nombre y sector: si la empresa está en UNIVERSO_MAPA se usan los de esa lista; si no, el nombre de Alpaca y el sector
// de la SEC (sectores.service.js; si todavía no se conoce, "Otros"). Si no hay universo automático (sin llaves de
// Alpaca y sin lista guardada), se usa UNIVERSO_MAPA completo como antes.
// Con UNA petición en lote de velas diarias se calcula, por empresa: precio, cambio de 1 día, 1 semana y 1 mes, y el
// volumen promedio en dólares de 20 días (el tamaño del cuadro). Se guarda 5 minutos por broker.
// Datos: el broker de la cabecera x-broker (con respaldo de Alpaca si ese broker no da velas, ver cadenaCompleta.js).
import boom from '@hapi/boom';
import mongoose from 'mongoose';
import { getBrokerDatos, nombreBroker } from './brokers/index.js';
import { obtenerContexto } from '../../../middlewares/contexto.middleware.js';
import config from '../../../config/config.js';
import Underlying from '../models/Underlying.js';
import { obtenerUniversoAuto } from './universo.service.js';
import { sectoresDe, SECTOR_OTROS } from './sectores.service.js';

// Cuántas empresas del universo automático se dibujan (con más, los cuadros chicos ya no se leen)
// TAMANO_MAPA = 150 [Equipo]: con más empresas los cuadros quedan tan chicos que ya no se leen.
export const TAMANO_MAPA = 150;

// [ticker, nombre, sector] — lista de respaldo y fuente de nombres y sectores de las empresas conocidas
// UNIVERSO_MAPA: lista fija [ticker, nombre, sector] de empresas grandes del S&P 500 (11 sectores estándar GICS, traducidos).
//   Se usa como respaldo si no hay universo automático, y para dar nombre y sector bonitos a las conocidas.
export const UNIVERSO_MAPA = [
    ['AAPL', 'Apple', 'Tecnología'], ['MSFT', 'Microsoft', 'Tecnología'], ['NVDA', 'NVIDIA', 'Tecnología'], ['AVGO', 'Broadcom', 'Tecnología'],
    ['ORCL', 'Oracle', 'Tecnología'], ['CRM', 'Salesforce', 'Tecnología'], ['ADBE', 'Adobe', 'Tecnología'], ['AMD', 'AMD', 'Tecnología'],
    ['CSCO', 'Cisco', 'Tecnología'], ['ACN', 'Accenture', 'Tecnología'], ['IBM', 'IBM', 'Tecnología'], ['INTC', 'Intel', 'Tecnología'],
    ['QCOM', 'Qualcomm', 'Tecnología'], ['TXN', 'Texas Instruments', 'Tecnología'], ['INTU', 'Intuit', 'Tecnología'], ['AMAT', 'Applied Materials', 'Tecnología'],
    ['MU', 'Micron', 'Tecnología'], ['NOW', 'ServiceNow', 'Tecnología'], ['PANW', 'Palo Alto Networks', 'Tecnología'], ['ADI', 'Analog Devices', 'Tecnología'],
    ['LRCX', 'Lam Research', 'Tecnología'], ['KLAC', 'KLA', 'Tecnología'],
    ['GOOGL', 'Alphabet', 'Comunicaciones'], ['META', 'Meta Platforms', 'Comunicaciones'], ['NFLX', 'Netflix', 'Comunicaciones'],
    ['DIS', 'Disney', 'Comunicaciones'], ['TMUS', 'T-Mobile US', 'Comunicaciones'], ['VZ', 'Verizon', 'Comunicaciones'], ['T', 'AT&T', 'Comunicaciones'],
    ['CMCSA', 'Comcast', 'Comunicaciones'],
    ['AMZN', 'Amazon', 'Consumo cíclico'], ['TSLA', 'Tesla', 'Consumo cíclico'], ['HD', 'Home Depot', 'Consumo cíclico'], ['MCD', "McDonald's", 'Consumo cíclico'],
    ['NKE', 'Nike', 'Consumo cíclico'], ['LOW', "Lowe's", 'Consumo cíclico'], ['SBUX', 'Starbucks', 'Consumo cíclico'], ['BKNG', 'Booking', 'Consumo cíclico'],
    ['TJX', 'TJX', 'Consumo cíclico'], ['CMG', 'Chipotle', 'Consumo cíclico'],
    ['WMT', 'Walmart', 'Consumo básico'], ['PG', 'Procter & Gamble', 'Consumo básico'], ['COST', 'Costco', 'Consumo básico'], ['KO', 'Coca-Cola', 'Consumo básico'],
    ['PEP', 'PepsiCo', 'Consumo básico'], ['PM', 'Philip Morris', 'Consumo básico'], ['MO', 'Altria', 'Consumo básico'], ['MDLZ', 'Mondelez', 'Consumo básico'],
    ['CL', 'Colgate-Palmolive', 'Consumo básico'], ['TGT', 'Target', 'Consumo básico'],
    ['LLY', 'Eli Lilly', 'Salud'], ['UNH', 'UnitedHealth', 'Salud'], ['JNJ', 'Johnson & Johnson', 'Salud'], ['ABBV', 'AbbVie', 'Salud'],
    ['MRK', 'Merck', 'Salud'], ['TMO', 'Thermo Fisher', 'Salud'], ['ABT', 'Abbott', 'Salud'], ['PFE', 'Pfizer', 'Salud'],
    ['DHR', 'Danaher', 'Salud'], ['AMGN', 'Amgen', 'Salud'], ['ISRG', 'Intuitive Surgical', 'Salud'], ['BMY', 'Bristol-Myers Squibb', 'Salud'],
    ['GILD', 'Gilead', 'Salud'], ['CVS', 'CVS Health', 'Salud'],
    ['BRK.B', 'Berkshire Hathaway', 'Financiero'], ['JPM', 'JPMorgan Chase', 'Financiero'], ['V', 'Visa', 'Financiero'], ['MA', 'Mastercard', 'Financiero'],
    ['BAC', 'Bank of America', 'Financiero'], ['WFC', 'Wells Fargo', 'Financiero'], ['GS', 'Goldman Sachs', 'Financiero'], ['MS', 'Morgan Stanley', 'Financiero'],
    ['AXP', 'American Express', 'Financiero'], ['BLK', 'BlackRock', 'Financiero'], ['C', 'Citigroup', 'Financiero'], ['SCHW', 'Charles Schwab', 'Financiero'],
    ['SPGI', 'S&P Global', 'Financiero'], ['PYPL', 'PayPal', 'Financiero'],
    ['XOM', 'Exxon Mobil', 'Energía'], ['CVX', 'Chevron', 'Energía'], ['COP', 'ConocoPhillips', 'Energía'], ['SLB', 'Schlumberger', 'Energía'],
    ['EOG', 'EOG Resources', 'Energía'], ['OXY', 'Occidental', 'Energía'],
    ['CAT', 'Caterpillar', 'Industrial'], ['GE', 'GE Aerospace', 'Industrial'], ['HON', 'Honeywell', 'Industrial'], ['UNP', 'Union Pacific', 'Industrial'],
    ['RTX', 'RTX', 'Industrial'], ['BA', 'Boeing', 'Industrial'], ['LMT', 'Lockheed Martin', 'Industrial'], ['DE', 'Deere', 'Industrial'],
    ['UPS', 'UPS', 'Industrial'], ['ADP', 'ADP', 'Industrial'],
    ['LIN', 'Linde', 'Materiales'], ['SHW', 'Sherwin-Williams', 'Materiales'], ['FCX', 'Freeport-McMoRan', 'Materiales'], ['NEM', 'Newmont', 'Materiales'],
    ['PLD', 'Prologis', 'Inmobiliario'], ['AMT', 'American Tower', 'Inmobiliario'], ['EQIX', 'Equinix', 'Inmobiliario'],
    ['NEE', 'NextEra Energy', 'Servicios públicos'], ['DUK', 'Duke Energy', 'Servicios públicos'], ['SO', 'Southern Co.', 'Servicios públicos'],
];

// VIGENCIA_MS = 5 × 60 × 1000 = 5 minutos [Equipo]: el mapa se recalcula como máximo cada 5 min (no hay que pedirlo en cada clic).
const VIGENCIA_MS = 5 * 60 * 1000;
const memoria = new Map(); // broker → { hasta, promesa }

// r4 = redondea a 4 decimales. cambio(c, atras) = último cierre / cierre de hace "atras" velas − 1.
//   EJEMPLO: cierre hoy 105, hace 5 velas 100 → 105/100 − 1 = 0.05 = +5 % en la semana.
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 10000) / 10000 : null);
const cambio = (c, atras) => (c.length > atras && c[c.length - 1 - atras] > 0 ? r4(c[c.length - 1] / c[c.length - 1 - atras] - 1) : null);

// Empresas dadas de alta en la base que no estén en el universo (si Mongo no responde, se sigue sin ellas)
// empresasDeLaBase: agrega las empresas dadas de alta en Mongo (underlyings). maxTimeMS(3000) = si Mongo tarda más de 3 s, se sigue sin ellas.
const empresasDeLaBase = async () => {
    if (mongoose.connection.readyState !== 1) return [];
    try {
        const filas = await Underlying.find({ activo: { $ne: false } }).select('ticker nombre sector').lean().maxTimeMS(3000);
        return filas.map((u) => [String(u.ticker).toUpperCase(), u.nombre || u.ticker, u.sector || 'Otras']);
    } catch { return []; }
};

const CONOCIDAS = new Map(UNIVERSO_MAPA.map(([t, nombre, sector]) => [t, { nombre, sector }]));

// Empresas del mapa: las más negociadas de Alpaca (universo automático) o, si no hay, la lista fija
// empresasDelMapa: las 150 más negociadas de Alpaca (universo automático) o, si no hay, la lista fija.
const empresasDelMapa = async () => {
    const auto = await obtenerUniversoAuto().catch(() => null);
    if (!auto?.tickers?.length) return { lista: UNIVERSO_MAPA, fuente_lista: 'lista_fija' };
    const tickers = auto.tickers.slice(0, TAMANO_MAPA);
    const sectores = await sectoresDe(tickers.filter((t) => !CONOCIDAS.has(t))).catch(() => ({}));
    const lista = tickers.map((t) => [
        t,
        CONOCIDAS.get(t)?.nombre ?? auto.nombres?.[t] ?? t,
        CONOCIDAS.get(t)?.sector ?? sectores[t] ?? SECTOR_OTROS,
    ]);
    return { lista, fuente_lista: 'alpaca' };
};

// calcular: junta las listas sin repetir y pide las velas de TODAS en una sola petición (30 velas, 50 días naturales ≈ 1.5 meses).
const calcular = async () => {
    const [{ lista: base, fuente_lista: fuenteLista }, extra] = await Promise.all([empresasDelMapa(), empresasDeLaBase()]);
    const vistos = new Set();
    const lista = [...base, ...extra].filter(([t]) => (vistos.has(t) ? false : vistos.add(t)));
    const solicitado = nombreBroker('alpaca');
    const broker = getBrokerDatos(solicitado);
    const barras = await broker.obtenerBars({ symbols: lista.map(([t]) => t), timeframe: '1Day', limit: 30, dias: 50, feed: 'iex' });

    const empresas = [];
    for (const [ticker, nombre, sector] of lista) {
        const b = (barras?.[ticker] ?? []).filter((x) => Number(x.c) > 0);
        if (b.length < 2) continue;
        const c = b.map((x) => Number(x.c));
        const ult = b.slice(-20);
        // volumen en dólares (promedio 20 días) = suma de (cierre × volumen) de las últimas 20 velas / 20.
        //   20 velas ≈ 1 mes bursátil. Es el tamaño del cuadro en el mapa.
        const volumenUsd = ult.reduce((s, x) => s + Number(x.c) * Number(x.v || 0), 0) / ult.length;
        empresas.push({
            ticker, nombre, sector,
            precio: c[c.length - 1],
            // 1 vela = 1 día, 5 velas = 1 semana (5 días hábiles), 21 velas = 1 mes (≈ 21 días hábiles).
            cambio_1d: cambio(c, 1),
            cambio_1s: cambio(c, 5),
            cambio_1m: cambio(c, 21),
            volumen_usd: Math.round(volumenUsd),
            fecha: String(b[b.length - 1].t).slice(0, 10),
        });
    }

    if (!empresas.length) {
        throw boom.badGateway('No llegaron velas válidas de ningún ticker para construir el mapa. Revisa el proveedor de datos de mercado.');
    }

    // Resumen por sector: cambio promedio ponderado por volumen en dólares
    // Cambio del sector = promedio PONDERADO por volumen en dólares: Σ(cambio × volumen) / Σ(volumen).
    //   Así una empresa enorme pesa más que una chica (igual que un índice).
    const sectores = {};
    for (const e of empresas) {
        const s = (sectores[e.sector] ??= { sector: e.sector, empresas: 0, peso: 0, suma_1d: 0, suben: 0, bajan: 0 });
        s.empresas++; s.peso += e.volumen_usd; s.suma_1d += (e.cambio_1d ?? 0) * e.volumen_usd;
        if ((e.cambio_1d ?? 0) > 0) s.suben++; else if ((e.cambio_1d ?? 0) < 0) s.bajan++;
    }
    const resumen = Object.values(sectores).map((s) => ({
        sector: s.sector, empresas: s.empresas, suben: s.suben, bajan: s.bajan, cambio_1d: s.peso ? r4(s.suma_1d / s.peso) : null,
    })).sort((a, b) => b.empresas - a.empresas);

    // Identificar tanto el broker como un eventual respaldo y el simulador de Webull.
    const respaldo = (obtenerContexto().datosRespaldo ?? []).includes('velas');
    const simulado = solicitado === 'webull' && config.WEBULL_SIMULADO === true;
    return {
        actualizado_en: new Date().toISOString(),
        broker: solicitado,
        fuente: respaldo ? `${solicitado} + alpaca (respaldo)` : simulado ? 'Webull SIMULADO' : solicitado,
        simulado,
        // De dónde salió la lista de empresas: alpaca (las más negociadas) o lista_fija (UNIVERSO_MAPA)
        universo: fuenteLista,
        ...(respaldo ? { respaldo_alpaca: `${solicitado} no regresó todas las velas: algunas son de Alpaca.` } : {}),
        total: empresas.length,
        suben: empresas.filter((e) => (e.cambio_1d ?? 0) > 0).length,
        bajan: empresas.filter((e) => (e.cambio_1d ?? 0) < 0).length,
        sectores: resumen,
        empresas,
        nota: simulado
            ? 'DATOS SIMULADOS: precios y volumen inventados para probar la interfaz. No son cotizaciones de mercado.'
            : 'Tamaño = volumen promedio negociado en dólares (20 días). Cambios con cierres diarios del broker.',
    };
};

// obtenerMapa: guarda la PROMESA (no el resultado) 5 minutos por broker; si llegan 10 peticiones juntas, se calcula una sola vez.
//   ?refrescar=true obliga a recalcular. Si el cálculo falla, se borra de la memoria para no guardar el error.
export const obtenerMapa = async (query = {}) => {
    const clave = nombreBroker('alpaca'); // caché independiente para Alpaca y Webull
    const m = memoria.get(clave);
    if (!(String(query.refrescar) === 'true') && m && m.hasta > Date.now()) return m.promesa;
    const promesa = calcular();
    memoria.set(clave, { hasta: Date.now() + VIGENCIA_MS, promesa });
    promesa.catch(() => {
        if (memoria.get(clave)?.promesa === promesa) memoria.delete(clave);
    });
    return promesa;
};
