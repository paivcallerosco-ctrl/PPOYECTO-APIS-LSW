// =====================================================================================================
// ARCHIVO: services/brokers/alpaca.adapter.js  →  CONEXIÓN CON ALPACA (TRADING API Y DATA API)
// QUÉ HACE: todas las llamadas a Alpaca: cuenta, posiciones, órdenes, cadena de opciones, precios, velas y noticias.
// DOS APIs: Trading API (paper-api.alpaca.markets/v2) para la cuenta y las órdenes;
//   Data API (data.alpaca.markets) para precios: /v2/stocks para acciones y /v1beta1 para opciones y noticias.
// =====================================================================================================
// Adaptador de Alpaca (paper trading por defecto).
// Contrato: sin llaves → boom.serverUnavailable (503); error del broker o sin respuesta a tiempo → boom.badGateway (502).
// config.ALPACA_TRADING_URL y config.ALPACA_DATA_URL son URLs base SIN versión: aquí se agrega /v2 o /v1beta1.
import boom from '@hapi/boom';
import config from '../../../../config/config.js';
import { pedirAlpaca } from './alpacaLimitador.js';

const llaves = () => {
    if (!config.ALPACA_KEY_ID || !config.ALPACA_SECRET_KEY) {
        throw boom.serverUnavailable('Alpaca no está configurado: faltan ALPACA_KEY_ID o ALPACA_SECRET_KEY.');
    }
};

// headers: Alpaca identifica al usuario con 2 cabeceras: APCA-API-KEY-ID y APCA-API-SECRET-KEY.
const headers = () => ({
    'APCA-API-KEY-ID': config.ALPACA_KEY_ID,
    'APCA-API-SECRET-KEY': config.ALPACA_SECRET_KEY,
    'Content-Type': 'application/json',
});

// fetch con límite de tiempo: si Alpaca no responde, la petición no se queda colgada.
// Pasa por la fila única (alpacaLimitador.js): así nunca se rebasa el límite por minuto de Alpaca (error 429).
const fetchAlpaca = async (url, options = {}) => {
    try {
        return await pedirAlpaca(url, {
            ...options,
            headers: { ...headers(), ...(options.headers || {}) },
        }, config.ALPACA_TIMEOUT_MS);
    } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
            throw boom.badGateway(`Alpaca no respondió en ${config.ALPACA_TIMEOUT_MS} ms.`);
        }
        throw boom.badGateway(`No se pudo conectar con Alpaca: ${error.message}`);
    }
};

const fetchJson = async (url, options = {}) => {
    const res = await fetchAlpaca(url, options);
    let texto;
    try {
        texto = await res.text();
    } catch (error) {
        throw boom.badGateway(`Alpaca cortó la respuesta: ${error.message}`);
    }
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

// Una orden por el client_order_id que le pusimos al enviarla. Sirve para recuperar una orden que Alpaca SÍ
// recibió aunque la respuesta se perdió (corte de red o timeout): así no se manda una segunda vez.
export const consultarOrdenPorClienteId = async (clientOrderId) => {
    llaves();
    const params = new URLSearchParams({ client_order_id: String(clientOrderId) });
    return fetchJson(`${config.ALPACA_TRADING_URL}/v2/orders:by_client_order_id?${params}`);
};

// Actividades de la cuenta que no son operaciones: asignaciones (OPASN) y expiraciones (OPEXP) de opciones, etc.
// desde: fecha (Date o 'YYYY-MM-DD'). Devuelve [{ id, activity_type, date, symbol, qty, ... }].
export const obtenerActividades = async ({ tipos = ['OPASN', 'OPEXP'], desde = null, porPagina = 100, maxPaginas = 10 } = {}) => {
    llaves();
    const params = new URLSearchParams({ activity_types: tipos.join(','), direction: 'desc', page_size: String(porPagina) });
    if (desde) params.set('after', new Date(desde).toISOString());
    const salida = [];
    for (let pagina = 0; pagina < maxPaginas; pagina++) {
        const data = await fetchJson(`${config.ALPACA_TRADING_URL}/v2/account/activities?${params}`);
        const lote = Array.isArray(data) ? data : [];
        salida.push(...lote);
        if (lote.length < porPagina) break;
        params.set('page_token', lote[lote.length - 1].id);
    }
    return salida;
};

export const cancelarOrden = async (id) => {
    llaves();
    const url = `${config.ALPACA_TRADING_URL}/v2/orders/${encodeURIComponent(id)}`;
    const res = await fetchAlpaca(url, { method: 'DELETE' });
    if (res.status === 204 || res.ok) return { id, cancelada: true };
    const body = await res.json().catch(() => ({}));
    throw boom.badGateway(`Alpaca: ${body?.message || `No se pudo cancelar la orden ${id}`}`);
};

// ---------- Data API ----------

// MAX_PAGINAS 20 [Equipo]: tope de páginas por consulta (cada página trae hasta 10,000 velas o cientos de contratos).
const MAX_PAGINAS = 20;

// Snapshots de la cadena: greeks, IV, bid/ask, último trade.
export const obtenerCadena = async (ticker, { vencimiento, vencimiento_desde, vencimiento_hasta, tipo, strike_gte, strike_lte } = {}) => {
    llaves();
    const t = String(ticker).toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');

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
        // Opciones usan v1beta1
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/options/snapshots/${encodeURIComponent(t)}?${params}`);
        Object.assign(snapshots, data?.snapshots ?? {});
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return { snapshots };
};

// Contratos de opciones de un subyacente, vigentes (status=active) o ya vencidos (status=inactive).
// Alpaca guarda los vencidos desde ~feb 2024. Los filtros de vencimiento y strike mantienen la respuesta chica.
export const obtenerContratosOpcion = async (ticker, { estado = 'active', tipo, vencimiento_desde, vencimiento_hasta, strike_gte, strike_lte } = {}) => {
    llaves();
    const t = String(ticker).toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    const params = new URLSearchParams({ underlying_symbols: t, status: estado, limit: '1000' });
    if (tipo) params.set('type', String(tipo).toLowerCase());
    if (vencimiento_desde) params.set('expiration_date_gte', vencimiento_desde);
    if (vencimiento_hasta) params.set('expiration_date_lte', vencimiento_hasta);
    if (strike_gte != null) params.set('strike_price_gte', String(strike_gte));
    if (strike_lte != null) params.set('strike_price_lte', String(strike_lte));
    const data = await fetchJson(`${config.ALPACA_TRADING_URL}/v2/options/contracts?${params}`);
    return data?.option_contracts ?? [];
};

// Velas diarias de UN contrato de opción (símbolo OCC), entre dos fechas yyyy-mm-dd.
export const obtenerBarrasOpcion = async (simbolo, { desde, hasta }) => {
    llaves();
    const params = new URLSearchParams({ symbols: simbolo, timeframe: '1Day', start: desde, end: hasta, limit: '50' });
    const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/options/bars?${params}`);
    return data?.bars?.[simbolo] ?? [];
};

// Precio spot de uno o varios tickers (batch).
export const obtenerSpot = async (tickers) => {
    llaves();
    const lista = (Array.isArray(tickers) ? tickers : [tickers])
        .map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (!lista.length) return {};
    const params = new URLSearchParams({ symbols: lista.join(','), feed: 'iex' });
    // Acciones: Data API /v2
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
// obtenerBars: VARIABLES: symbols = tickers, timeframe = tamaño de la vela ('1Day' = diaria), limit = cuántas velas,
//   feed 'iex' = datos gratuitos, adjustment 'split' = precios ajustados por splits, dias = cuántos días hacia atrás.
//   end = ahora − 15 minutos: el plan gratuito no deja pedir los últimos 15 minutos. Se pide de 100 en 100 tickers.
//   inicio / fin (opcionales, ISO con hora) = ventana exacta para velas intradía (5Min, 1Hour…); sin ellas se usa `dias`.
export const obtenerBars = async ({ symbols, timeframe = '1Day', limit = 25, feed = 'iex', adjustment = 'split', dias = 40, inicio, fin } = {}) => {
    llaves();
    const lista = (Array.isArray(symbols) ? symbols : [symbols])
        .map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (lista.length === 0) return {};

    const end = new Date();
    end.setMinutes(end.getMinutes() - 15);
    const start = new Date();
    start.setDate(start.getDate() - dias);
    const startStr = inicio ?? start.toISOString().slice(0, 10);
    const endStr = fin ?? end.toISOString().slice(0, 10);

    const grupos = [];
    for (let i = 0; i < lista.length; i += 100) grupos.push(lista.slice(i, i + 100));

    const salida = {};
    let primerError = null;
    let gruposFallidos = 0;
    for (const grupo of grupos) {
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
                // Acciones: Data API /v2
                const data = await fetchJson(`${config.ALPACA_DATA_URL}/v2/stocks/bars?${params}`);
                for (const [sym, barras] of Object.entries(data?.bars ?? {})) {
                    (salida[sym] ??= []).push(...(barras ?? []));
                }
                if (!data?.next_page_token) break;
                params.set('page_token', data.next_page_token);
            }
        } catch (error) {
            primerError ??= error;
            gruposFallidos++;
            console.warn(`obtenerBars: fallo al pedir barras, se omite el grupo: ${error.message}`);
        }
    }
    // No disfrazar una caída total de Alpaca como "ticker sin datos".
    // Los lotes parciales todavía pueden devolver las empresas que sí respondieron.
    if (gruposFallidos === grupos.length && primerError) throw primerError;

    const porSimbolo = Math.max(Number(limit) || 0, 1);
    for (const sym of Object.keys(salida)) salida[sym] = salida[sym].slice(-porSimbolo);
    return salida;
};

// Noticias (Benzinga vía Alpaca) de uno o varios tickers, de la más nueva a la más vieja.
// Devuelve [{ id, titular, resumen, fuente, url, fecha, tickers }]. horas = ventana hacia atrás desde ahora.
export const obtenerNoticias = async ({ symbols, horas = 72, porPagina = 50, maxPaginas = 6 } = {}) => {
    llaves();
    const lista = (Array.isArray(symbols) ? symbols : [symbols])
        .map((x) => String(x ?? '').trim().toUpperCase()).filter(Boolean);
    if (lista.length === 0) return [];

    const params = new URLSearchParams({
        symbols: lista.join(','),
        start: new Date(Date.now() - horas * 60 * 60 * 1000).toISOString(),
        end: new Date().toISOString(),
        limit: String(porPagina),
        sort: 'desc',
        include_content: 'false',
    });

    const salida = [];
    for (let pagina = 0; pagina < maxPaginas; pagina++) {
        // Noticias: Data API /v1beta1
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/news?${params}`);
        for (const n of data?.news ?? []) {
            salida.push({
                id: n.id,
                titular: n.headline ?? '',
                resumen: n.summary ?? '',
                fuente: n.source ?? null,
                url: n.url ?? null,
                fecha: n.created_at ?? n.updated_at ?? null,
                tickers: (n.symbols ?? []).map((s) => String(s).toUpperCase()),
            });
        }
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return salida;
};