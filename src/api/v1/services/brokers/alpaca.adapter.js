// Adaptador de Alpaca (paper trading por defecto).
// Contrato: sin llaves → boom.serverUnavailable (503); error del broker → boom.badGateway (502).
import boom from '@hapi/boom';
import config from '../../../../config/config.js';

const llaves = () => {
    if (!config.ALPACA_KEY_ID || !config.ALPACA_SECRET_KEY) {
        throw boom.serverUnavailable('Alpaca no está configurado: faltan ALPACA_KEY_ID o ALPACA_SECRET_KEY.');
    }
};

const headers = () => ({
    'APCA-API-KEY-ID': config.ALPACA_KEY_ID,
    'APCA-API-SECRET-KEY': config.ALPACA_SECRET_KEY,
    'Content-Type': 'application/json',
});

const fetchJson = async (url, options = {}) => {
    let res;
    try {
        res = await fetch(url, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
    } catch (error) {
        throw boom.badGateway(`No se pudo conectar con Alpaca: ${error.message}`);
    }
    const texto = await res.text();
    let body = {};
    try { body = texto ? JSON.parse(texto) : {}; } catch { body = { raw: texto }; }
    if (!res.ok) {
        const motivo = body?.message || body?.error || `HTTP ${res.status}`;
        throw boom.badGateway(`Alpaca: ${motivo}`);
    }
    return body;
};

// ---------- Trading API (paper por defecto) ----------

export const obtenerCuenta = async () => {
    llaves();
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/account`);
};

export const obtenerPosiciones = async () => {
    llaves();
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/positions`);
};

export const listarOrdenes = async ({ status, after, until, limit } = {}) => {
    llaves();
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (after) params.set('after', after);
    if (until) params.set('until', until);
    if (limit) params.set('limit', limit);
    const qs = params.toString();
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/orders${qs ? `?${qs}` : ''}`);
};

export const consultarOrden = async (id) => {
    llaves();
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/orders/${encodeURIComponent(id)}`);
};

export const enviarOrden = async (orden) => {
    llaves();
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/orders`, {
        method: 'POST',
        body: JSON.stringify(orden),
    });
};

export const cancelarOrden = async (id) => {
    llaves();
    const url = `${config.ALPACA_TRADING_URL}/v2/orders/${encodeURIComponent(id)}`;
    const res = await fetch(url, { method: 'DELETE', headers: headers() });
    if (res.status === 204 || res.ok) return { id, cancelada: true };
    const body = await res.json().catch(() => ({}));
    throw boom.badGateway(`Alpaca: ${body?.message || `No se pudo cancelar la orden ${id}`}`);
};

// ---------- Data API ----------

// Alpaca pagina sus respuestas: el `limit` es el total de la página (no por símbolo) y, si hay más datos,
// regresa `next_page_token`. MAX_PAGINAS evita un ciclo infinito si Alpaca repitiera el token.
const MAX_PAGINAS = 20;

// Snapshots de la cadena: greeks, IV, bid/ask, último trade.
// Filtros soportados por Alpaca: feed, type, strike_price_gte/lte, expiration_date_gte/lte, limit.
// `vencimiento` pide una fecha exacta; `vencimiento_desde` / `vencimiento_hasta` piden un rango (YYYY-MM-DD).
// Regresa { snapshots } con todas las páginas juntas.
export const obtenerCadena = async (ticker, { vencimiento, vencimiento_desde, vencimiento_hasta, tipo, strike_gte, strike_lte } = {}) => {
    llaves();
    const t = String(ticker).toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');

    // 👇 CAMBIO: feed 'indicative' para plan gratuito
    const params = new URLSearchParams({ feed: 'indicative', limit: '1000' });
    if (tipo) params.set('type', String(tipo).toLowerCase());
    if (vencimiento) {
        params.set('expiration_date_gte', vencimiento);
        params.set('expiration_date_lte', vencimiento);
    } else {
        if (vencimiento_desde) params.set('expiration_date_gte', vencimiento_desde);
        if (vencimiento_hasta) params.set('expiration_date_lte', vencimiento_hasta);
    }
    if (strike_gte != null) params.set('strike_price_gte', strike_gte);
    if (strike_lte != null) params.set('strike_price_lte', strike_lte);

    const snapshots = {};
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/options/snapshots/${encodeURIComponent(t)}?${params}`);
        Object.assign(snapshots, data?.snapshots ?? {});
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return { snapshots };
};

// Precio spot de uno o varios tickers (batch).
export const obtenerSpot = async (tickers) => {
    llaves();
    const lista = (Array.isArray(tickers) ? tickers : [tickers])
        .map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (!lista.length) return {};
    const params = new URLSearchParams({ symbols: lista.join(','), feed: 'iex' });
    const data = await fetchJson(`${config.ALPACA_DATA_URL}/v2/stocks/snapshots?${params}`);
    const mapa = data?.snapshots ?? data ?? {};
    const out = {};
    for (const [sym, snap] of Object.entries(mapa)) {
        const p = snap?.latestTrade?.p ?? snap?.latestQuote?.ap ?? null;
        out[sym] = p != null ? Number(p) : null;
    }
    return out;
};

// Histórico de barras en batch (5d, 20d, etc.). Usado por /analisis/preseleccion y /recomendaciones.
// `limit` = barras por símbolo: se piden todas las páginas del rango y se dejan las últimas `limit` de cada uno.
export const obtenerBars = async ({ symbols, timeframe = '1Day', limit = 25, feed = 'iex', adjustment = 'split', dias = 40 } = {}) => {
    llaves();
    const lista = (Array.isArray(symbols) ? symbols : [symbols])
        .map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (lista.length === 0) return {};

    // Rango de fechas: últimos `dias` días (Alpaca exige start)
    const end = new Date();
    end.setMinutes(end.getMinutes() - 15); // Restamos 15 min por el delay del feed
    const start = new Date();
    start.setDate(start.getDate() - dias);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);

    // Batch en grupos de 100 para no exceder el largo de URL
    const grupos = [];
    for (let i = 0; i < lista.length; i += 100) grupos.push(lista.slice(i, i + 100));

    const salida = {};
    for (const grupo of grupos) {
        // El limit de Alpaca cuenta el total de barras de la página, no por símbolo: se pide el máximo (10000)
        const params = new URLSearchParams({
            symbols: grupo.join(','),
            timeframe,
            start: startStr,
            end: endStr,
            limit: '10000',
            feed,
            adjustment,
        });
        try {
            for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
                const data = await fetchJson(`${config.ALPACA_DATA_URL}/v2/stocks/bars?${params}`);
                // Un mismo símbolo puede venir repartido en dos páginas: se juntan sus barras
                for (const [sym, barras] of Object.entries(data?.bars ?? {})) {
                    (salida[sym] ??= []).push(...(barras ?? []));
                }
                if (!data?.next_page_token) break;
                params.set('page_token', data.next_page_token);
            }
        } catch (error) {
            // No abortar: si un grupo falla (ej. un ticker sin datos), se omite y sigue con los demás
            console.warn(`obtenerBars: fallo al pedir barras, se omite el grupo: ${error.message}`);
        }
    }

    // Las últimas `limit` barras de cada símbolo (vienen en orden cronológico)
    const porSimbolo = Math.max(Number(limit) || 0, 1);
    for (const sym of Object.keys(salida)) salida[sym] = salida[sym].slice(-porSimbolo);
    return salida;
};