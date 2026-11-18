// =====================================================================================================
// ARCHIVO: services/brokers/cadenaCompleta.js  →  RELLENAR LA CADENA DE OPCIONES CON PRECIOS TEÓRICOS
// =====================================================================================================
// Cadena de opciones COMPLETA para los recomendadores, sin importar el broker.
// Problema: fuera de horario, con el plan gratuito de Alpaca o con Webull sin suscripción de datos de opciones, muchos
// contratos llegan sin bid/ask o sin griegas, y entonces ninguna estrategia pasa sus filtros ("no encontró contratos").
// Solución: a cada contrato al que le falte algo se le pone un precio TEÓRICO (Black-Scholes) con:
//   - la IV del propio contrato si la trae; si no, la IV mediana de la cadena; si no, la volatilidad histórica de 30 días;
//   - si el contrato trae último precio negociado (latestTrade), ese manda sobre el teórico.
// Los contratos completados llevan estimado: true y la petición queda marcada (contexto.preciosEstimados) para que
// /recomendaciones avise que hay precios teóricos. Los contratos con cotización real NO se tocan.
// Con Alpaca, si los snapshots llegan vacíos, se usan los contratos de la Trading API (/v2/options/contracts).
// PRECIOS_TEORICOS=false en el .env lo apaga.
import config from '../../../../config/config.js';
import { obtenerContexto } from '../../../../middlewares/contexto.middleware.js';
import * as alpaca from './alpaca.adapter.js';
import { obtenerContratos } from './alpaca.datos.js';

// OCC: TICKER + AAMMDD + C/P + strike × 1000 en 8 dígitos. EJ: AAPL261218C00110000 = call 110 del 18-dic-2026.
// DIA_MS = 86400e3 = 86,400,000 milisegundos en un día.
const OCC = /^([A-Z.]+?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
const DIA_MS = 86400e3;

const leerOcc = (s) => {
    const m = OCC.exec(String(s ?? '').toUpperCase());
    if (!m) return null;
    return { fecha: `20${m[2]}-${m[3]}-${m[4]}`, call: m[5] === 'C', strike: Number(m[6]) / 1000 };
};

// N(x): probabilidad acumulada de la normal estándar. Aproximación polinomial de Abramowitz y Stegun (1964, fórmula 26.2.17)
//   [Estándar]: los números 0.2316419, 0.3193815, −0.3565638, 1.781478, −1.821256 y 1.330274 son las constantes de esa
//   fórmula; 0.3989423 = 1/√(2π). Error menor a 0.0000001.
const N = (x) => {
    const k = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * k * (0.3193815 + k * (-0.3565638 + k * (1.781478 + k * (-1.821256 + k * 1.330274))));
    return x > 0 ? 1 - p : p;
};

// Black-Scholes (r = 4%): precio y griegas por acción
// blackScholes [Black-Scholes 1973]: d1 = (ln(S/K) + (r + σ²/2)·T) / (σ·√T);  d2 = d1 − σ·√T
//   call = S·N(d1) − K·e^(−rT)·N(d2);  put = K·e^(−rT)·N(−d2) − S·N(−d1)
//   r = 4 % [Equipo] (tasa aproximada); T mínimo = 1 día (1/365) para no dividir entre 0; precio mínimo $0.01.
//   vega / 100 = por 1 punto de volatilidad; theta / 365 = por día de calendario.
export const blackScholes = (S, K, anios, iv, call) => {
    const T = Math.max(anios, 1 / 365);
    const r = 0.04;
    const v = iv * Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / v;
    const d2 = d1 - v;
    const pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
    const precio = call ? S * N(d1) - K * Math.exp(-r * T) * N(d2) : K * Math.exp(-r * T) * N(-d2) - S * N(-d1);
    return {
        precio: Math.max(precio, 0.01),
        delta: call ? N(d1) : N(d1) - 1,
        gamma: pdf / (S * v),
        vega: S * pdf * Math.sqrt(T) / 100,
        theta: (-(S * pdf * iv) / (2 * Math.sqrt(T)) - (call ? 1 : -1) * r * K * Math.exp(-r * T) * N(call ? d2 : -d2)) / 365,
    };
};

const cotizacionValida = (s) => {
    const bp = Number(s?.latestQuote?.bp);
    const ap = Number(s?.latestQuote?.ap);
    return bp > 0 && ap > 0 && ap >= bp;
};
const tieneGriegas = (s) => Number.isFinite(Number(s?.greeks?.delta)) && s?.greeks?.delta !== null;

// mediana: solo IVs entre 3 % y 300 % (las demás son datos basura). EJ: [0.25, 0.30, 0.28] → ordenadas → 0.28.
const mediana = (xs) => {
    const v = xs.filter((x) => Number.isFinite(x) && x > 0.03 && x < 3).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : null;
};

// Volatilidad histórica anualizada con cierres diarios
// hvDe [Estándar]: volatilidad histórica = desviación estándar de los rendimientos ln(Cₜ/Cₜ₋₁) × √252. Pide al menos 15 cierres.
const hvDe = (barras) => {
    const c = (barras ?? []).map((b) => Number(b.c)).filter((x) => x > 0);
    if (c.length < 15) return null;
    const r = [];
    for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
    const m = r.reduce((a, b) => a + b, 0) / r.length;
    const varianza = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
    return Math.sqrt(varianza * 252);
};

const r2 = (x) => Math.round(x * 100) / 100;

// 800 días hacia adelante ≈ 2.2 años: alcanza para ver las LEAPS más lejanas.
const contratosAlpaca = async (ticker, filtros) => {
    const hoy = new Date().toISOString().slice(0, 10);
    const desde = filtros.vencimiento ?? filtros.vencimiento_desde ?? hoy;
    const hasta = filtros.vencimiento ?? filtros.vencimiento_hasta ?? new Date(Date.now() + 800 * DIA_MS).toISOString().slice(0, 10);
    const lista = await obtenerContratos(ticker, { desde, hasta });
    return lista.filter((c) => {
        if (filtros.tipo && String(c.type).toLowerCase() !== String(filtros.tipo).toLowerCase()) return false;
        const k = Number(c.strike_price);
        if (filtros.strike_gte != null && k < Number(filtros.strike_gte)) return false;
        if (filtros.strike_lte != null && k > Number(filtros.strike_lte)) return false;
        return true;
    }).map((c) => String(c.symbol).toUpperCase());
};

/** Completa los contratos sin bid/ask o sin griegas. adaptador: el del broker; nombre: 'alpaca' | 'webull' | 'ibkr'. */
export const completarCadena = async (adaptador, nombre, ticker, filtros, crudo) => {
    if (String(process.env.PRECIOS_TEORICOS ?? '').toLowerCase() === 'false') return crudo;
    const snapshots = { ...(crudo?.snapshots ?? {}) };

    // Alpaca sin snapshots (fuera de horario / plan gratuito): la lista de contratos sí viene en la Trading API
    if (!Object.keys(snapshots).length && nombre === 'alpaca') {
        try { for (const s of await contratosAlpaca(ticker, filtros)) snapshots[s] = {}; } catch { /* sin contratos: nada que completar */ }
    }

    const faltan = Object.entries(snapshots).filter(([, s]) => !cotizacionValida(s) || !tieneGriegas(s));
    if (!faltan.length) return { ...crudo, snapshots };

    let spot = null;
    try { spot = Number((await adaptador.obtenerSpot([ticker]))?.[String(ticker).toUpperCase()]) || null; } catch { /* sin spot */ }
    let hv = null;
    try {
        const barras = (await adaptador.obtenerBars({ symbols: [ticker], timeframe: '1Day', limit: 31, dias: 50, feed: 'iex' }))?.[String(ticker).toUpperCase()];
        hv = hvDe(barras);
        if (!spot && barras?.length) spot = Number(barras[barras.length - 1].c) || null;
    } catch { /* sin barras */ }
    if (!(spot > 0)) return { ...crudo, snapshots };

    const ivBase = mediana(Object.values(snapshots).map((s) => Number(s?.impliedVolatility))) ?? hv;
    if (!(ivBase > 0)) return { ...crudo, snapshots };

    const ahora = Date.now();
    let completados = 0;
    for (const [occ, s] of faltan) {
        const o = leerOcc(occ);
        if (!o) continue;
        const anios = (new Date(`${o.fecha}T21:00:00Z`).getTime() - ahora) / (365 * DIA_MS);
        if (anios <= 0) continue;
        const iv = Number(s?.impliedVolatility) > 0.03 ? Number(s.impliedVolatility) : ivBase;
        const g = blackScholes(spot, o.strike, anios, iv, o.call);
        const nuevo = { ...s, impliedVolatility: s?.impliedVolatility ?? r2(iv * 10000) / 10000 };
        if (!cotizacionValida(s)) {
            const ultimo = Number(s?.latestTrade?.p);
            const precio = ultimo > 0 ? ultimo : g.precio;
            // bid/ask inventado = precio ± 3 % (mínimo 1 centavo). EJ: precio 2.00 → bid 1.94, ask 2.06.
            const medio = Math.max(precio * 0.03, 0.01);
            nuevo.latestQuote = { ...(s?.latestQuote ?? {}), bp: r2(Math.max(precio - medio, 0.01)), ap: r2(precio + medio) };
            if (!(ultimo > 0)) nuevo.latestTrade = { p: r2(precio) };
        }
        if (!tieneGriegas(s)) {
            nuevo.greeks = { delta: Number(g.delta.toFixed(4)), gamma: Number(g.gamma.toFixed(5)), theta: Number(g.theta.toFixed(4)), vega: Number(g.vega.toFixed(4)), rho: 0 };
        }
        nuevo.estimado = true;
        snapshots[occ] = nuevo;
        completados++;
    }
    if (completados) {
        const ctx = obtenerContexto();
        if (ctx && typeof ctx === 'object') ctx.preciosEstimados = (ctx.preciosEstimados ?? 0) + completados;
    }
    return { ...crudo, snapshots };
};

// ---------- Respaldo de DATOS de mercado con Alpaca ----------
// Si el broker elegido (Webull, IBKR) no regresa precios, velas o cadena (por ejemplo, la cuenta no tiene suscripción de
// datos de mercado), para ANALIZAR se usan los datos de Alpaca. Las órdenes siempre van al broker elegido.
const alpacaConfigurado = () => Boolean(config.ALPACA_KEY_ID && config.ALPACA_SECRET_KEY);
const marcarRespaldo = (que) => {
    const ctx = obtenerContexto();
    if (ctx && typeof ctx === 'object') ctx.datosRespaldo = [...new Set([...(ctx.datosRespaldo ?? []), que])];
};
const simbolosDe = (x) => (Array.isArray(x) ? x : [x]).map((s) => String(s ?? '').trim().toUpperCase()).filter(Boolean);

/** El adaptador con la cadena completada y respaldo de datos de Alpaca (el resto de funciones igual). */
// conCadenaCompleta: "envuelve" al adaptador: si Webull o IBKR no regresan velas, precios o cadena, se usan los de Alpaca
//   (solo para ANALIZAR; las órdenes nunca cambian de broker).
export const conCadenaCompleta = (adaptador, nombre) => {
    const conRespaldo = nombre !== 'alpaca' && alpacaConfigurado();
    const envuelto = {
        ...adaptador,
        obtenerBars: async (opciones = {}) => {
            let r = {};
            try { r = (await adaptador.obtenerBars(opciones)) ?? {}; } catch (error) {
                // Nunca ocultar un broker sin configurar (503) detrás de datos de Alpaca.
                if (!conRespaldo || error?.output?.statusCode === 503) throw error;
            }
            const faltan = simbolosDe(opciones.symbols).filter((s) => !(r?.[s]?.length));
            if (conRespaldo && faltan.length) {
                const extra = await alpaca.obtenerBars({ ...opciones, symbols: faltan }).catch(() => ({}));
                if (Object.keys(extra ?? {}).length) { r = { ...r, ...extra }; marcarRespaldo('velas'); }
            }
            return r;
        },
        obtenerSpot: async (tickers) => {
            let r = {};
            try { r = (await adaptador.obtenerSpot(tickers)) ?? {}; } catch (error) {
                if (!conRespaldo || error?.output?.statusCode === 503) throw error;
            }
            const faltan = simbolosDe(tickers).filter((s) => !(Number(r?.[s]) > 0));
            if (conRespaldo && faltan.length) {
                const extra = await alpaca.obtenerSpot(faltan).catch(() => ({}));
                if (Object.keys(extra ?? {}).length) { r = { ...r, ...extra }; marcarRespaldo('precios'); }
            }
            return r;
        },
        obtenerNoticias: async (opciones = {}) => {
        return adaptador.obtenerNoticias(opciones);
        },
        obtenerCadena: async (ticker, filtros = {}) => {
            let crudo;
            let fuente = adaptador;
            let fuenteNombre = nombre;
            try {
                crudo = await adaptador.obtenerCadena(ticker, filtros);
                if (conRespaldo && !Object.keys(crudo?.snapshots ?? {}).length) throw new Error('cadena vacía');
            } catch (error) {
                if (!conRespaldo || error?.output?.statusCode === 503) throw error;
                crudo = await alpaca.obtenerCadena(ticker, filtros);
                fuente = alpaca; fuenteNombre = 'alpaca';
                marcarRespaldo('opciones');
            }
            // spot y velas para el precio teórico: los del adaptador envuelto (con su propio respaldo)
            return completarCadena(fuente === alpaca ? alpaca : envuelto, fuenteNombre, ticker, filtros, crudo);
        },
    };
    return envuelto;
};
