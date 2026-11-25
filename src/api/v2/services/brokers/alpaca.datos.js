// =====================================================================================================
// ARCHIVO: services/brokers/alpaca.datos.js  →  DIVIDENDOS Y OPEN INTEREST DESDE ALPACA
// =====================================================================================================
// Datos de mercado de Alpaca que el adaptador principal (alpaca.adapter.js, de Luis) todavía no trae:
//   - dividendos en efectivo (Corporate Actions, Data API /v1)
//   - contratos de opciones con open interest (Trading API /v2/options/contracts)
// Archivo aparte para no modificar el adaptador del equipo. Usa la MISMA configuración (config.js) y el mismo contrato
// de errores: sin llaves → 503 (serverUnavailable); Alpaca falla o no responde a tiempo → 502 (badGateway).
import boom from '@hapi/boom';
import config from '../../../../config/config.js';
import { pedirAlpaca } from './alpacaLimitador.js';

// llaves: sin ALPACA_KEY_ID o ALPACA_SECRET_KEY en el .env → 503 (el servidor no puede atender esto).
const llaves = () => {
    if (!config.ALPACA_KEY_ID || !config.ALPACA_SECRET_KEY) {
        throw boom.serverUnavailable('Alpaca no está configurado: faltan ALPACA_KEY_ID o ALPACA_SECRET_KEY.');
    }
};

// fetchJson: pide la URL con las llaves en las cabeceras y un tiempo máximo (ALPACA_TIMEOUT_MS). Error de Alpaca → 502.
const fetchJson = async (url) => {
    let res;
    try {
        // Pasa por la fila única de Alpaca (alpacaLimitador.js) para no rebasar su límite por minuto
        res = await pedirAlpaca(url, {
            headers: { 'APCA-API-KEY-ID': config.ALPACA_KEY_ID, 'APCA-API-SECRET-KEY': config.ALPACA_SECRET_KEY },
        }, config.ALPACA_TIMEOUT_MS);
    } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
            throw boom.badGateway(`Alpaca no respondió en ${config.ALPACA_TIMEOUT_MS} ms.`);
        }
        throw boom.badGateway(`No se pudo conectar con Alpaca: ${error.message}`);
    }
    let body = {};
    try { body = await res.json(); } catch { body = {}; }
    if (!res.ok) throw boom.badGateway(`Alpaca: ${body?.message || body?.error || `HTTP ${res.status}`}`);
    return body;
};

// MAX_PAGINAS 10 [Equipo]: tope de páginas (de 1000 registros cada una) para no quedar en un ciclo infinito.
const MAX_PAGINAS = 10;

/** Dividendos en efectivo de una acción entre dos fechas (ISO). Regresa [{ ex_date, payable_date, record_date, rate }]. */
export const obtenerDividendos = async (ticker, { desde, hasta }) => {
    llaves();
    const params = new URLSearchParams({ symbols: String(ticker).toUpperCase(), types: 'cash_dividend', start: desde, end: hasta, limit: '1000' });
    const out = [];
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1/corporate-actions?${params}`);
        out.push(...(data?.corporate_actions?.cash_dividends ?? []));
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return out;
};

/**
 * Contratos de opciones de una acción con su open interest (lo da la Trading API, no los snapshots).
 * Regresa [{ symbol, type, strike_price, expiration_date, open_interest, open_interest_date }].
 */
// tipo (opcional): 'call' o 'put' para pedir solo esa mitad de la cadena (menos páginas).
export const obtenerContratos = async (ticker, { desde, hasta, tipo } = {}) => {
    llaves();
    const params = new URLSearchParams({
        underlying_symbols: String(ticker).toUpperCase(), expiration_date_gte: desde, expiration_date_lte: hasta, limit: '1000',
    });
    if (tipo === 'call' || tipo === 'put') params.set('type', tipo);
    const out = [];
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const data = await fetchJson(`${config.ALPACA_TRADING_URL}/v2/options/contracts?${params}`);
        out.push(...(data?.option_contracts ?? []));
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return out;
};

// Operaciones INDIVIDUALES (trades) de una acción entre dos instantes ISO. feed 'sip' = todas las bolsas con 15 min de
// retraso en el plan gratuito. Cada trade: { t, p (precio), s (acciones), x (bolsa), c (condiciones; "I" = odd lot,
// operación de menos de 100 acciones) }. maxPaginas limita las páginas de 10,000 (muestra).
export const obtenerTradesAccion = async (ticker, { inicio, fin, feed = 'sip', maxPaginas = 3 }) => {
    llaves();
    const params = new URLSearchParams({ start: inicio, end: fin, limit: '10000', feed });
    const out = [];
    let completo = false;
    for (let pagina = 0; pagina < maxPaginas; pagina++) {
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v2/stocks/${encodeURIComponent(String(ticker).toUpperCase())}/trades?${params}`);
        out.push(...(data?.trades ?? []));
        if (!data?.next_page_token) { completo = true; break; }
        params.set('page_token', data.next_page_token);
    }
    return { trades: out, completo };
};

// Operaciones individuales de varios contratos de opciones (símbolos OCC). Cada trade: { t, p, s (contratos), x
// (bolsa), c (condición) }. Regresa { [occ]: [trades] }. Historial "indicative" del plan gratuito (OPRA en vivo es de pago).
export const obtenerTradesOpciones = async (simbolos, { inicio, fin, maxPaginas = 5 }) => {
    llaves();
    const params = new URLSearchParams({ symbols: simbolos.join(','), start: inicio, end: fin, limit: '10000' });
    const out = {};
    for (let pagina = 0; pagina < maxPaginas; pagina++) {
        const data = await fetchJson(`${config.ALPACA_DATA_URL}/v1beta1/options/trades?${params}`);
        for (const [occ, lista] of Object.entries(data?.trades ?? {})) (out[occ] ??= []).push(...(lista ?? []));
        if (!data?.next_page_token) break;
        params.set('page_token', data.next_page_token);
    }
    return out;
};
