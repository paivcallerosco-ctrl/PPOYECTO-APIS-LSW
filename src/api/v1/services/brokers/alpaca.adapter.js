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

// Snapshots de la cadena: greeks, IV, bid/ask, último trade.
// Filtros soportados por Alpaca: feed, type, strike_price_gte/lte, expiration_date_gte/lte, limit.
export const obtenerCadena = async (ticker, { vencimiento, tipo, strike_gte, strike_lte } = {}) => {
    llaves();
    const t = String(ticker).toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    const params = new URLSearchParams({ feed: 'opra' });
    if (tipo) params.set('type', String(tipo).toLowerCase());
    if (vencimiento) {
        params.set('expiration_date_gte', vencimiento);
        params.set('expiration_date_lte', vencimiento);
    }
    if (strike_gte != null) params.set('strike_price_gte', strike_gte);
    if (strike_lte != null) params.set('strike_price_lte', strike_lte);
    return fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/options/snapshots/${encodeURIComponent(t)}?${params}`);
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