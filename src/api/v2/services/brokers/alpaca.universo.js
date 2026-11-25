// =====================================================================================================
// ARCHIVO: services/brokers/alpaca.universo.js  →  LISTA DE EMPRESAS CON OPCIONES, SUS VOLÚMENES Y SUS NOMBRES
// =====================================================================================================
// Datos de Alpaca para armar el universo automático de las recomendaciones (ver services/universo.service.js)
// y para el nombre de las empresas (ver services/empresas.service.js):
//   - la lista de acciones activas que tienen opciones (Trading API /v2/assets con attributes=has_options)
//   - el precio y el volumen en dólares de muchas empresas a la vez (Data API /v2/stocks/snapshots, en lotes)
//   - los datos de UNA empresa por su ticker, con su nombre (Trading API /v2/assets/{ticker})
// Archivo aparte para no modificar el adaptador del equipo (alpaca.adapter.js). Usa la MISMA configuración (config.js)
// y el mismo contrato de errores: sin llaves → 503 (serverUnavailable); Alpaca falla o no responde → 502 (badGateway).
import boom from '@hapi/boom';
import config from '../../../../config/config.js';
import { pedirAlpaca } from './alpacaLimitador.js';

// Cuántas empresas se piden por llamada de snapshots (con más, la URL se vuelve demasiado larga)
export const EMPRESAS_POR_LOTE = 200;

const llaves = () => {
    if (!config.ALPACA_KEY_ID || !config.ALPACA_SECRET_KEY) {
        throw boom.serverUnavailable('Alpaca no está configurado: faltan ALPACA_KEY_ID o ALPACA_SECRET_KEY.');
    }
};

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
    if (res.status === 404) throw boom.notFound(`Alpaca no tiene esa empresa: ${body?.message || 'no encontrada'}.`);
    if (!res.ok) throw boom.badGateway(`Alpaca: ${body?.message || body?.error || `HTTP ${res.status}`}`);
    return body;
};

/**
 * Todas las acciones de EE. UU. activas que tienen opciones listadas en Alpaca (una sola llamada, son miles).
 * Regresa [{ symbol, name, exchange, tradable }].
 */
export const obtenerActivosConOpciones = async () => {
    llaves();
    const params = new URLSearchParams({ status: 'active', asset_class: 'us_equity', attributes: 'has_options' });
    const data = await fetchJson(`${config.ALPACA_TRADING_URL}/v2/assets?${params}`);
    return (Array.isArray(data) ? data : []).map((a) => ({
        symbol: String(a.symbol ?? '').toUpperCase(),
        name: a.name ?? '',
        exchange: a.exchange ?? '',
        tradable: a.tradable === true,
    }));
};

/**
 * Precio y volumen en dólares del último día completo de muchas empresas, en lotes de EMPRESAS_POR_LOTE.
 * volumen_usd = cierre × acciones negociadas del día anterior (prevDailyBar); si no viene, el del día (dailyBar).
 * Feed IEX (plan gratuito): el volumen es solo el de esa bolsa, pero sirve para ORDENAR de mayor a menor.
 * Un lote que falla se omite; si fallan todos, se lanza el primer error.
 * Regresa { TICKER: { precio, volumen_usd } }.
 */
// EJ volumen en dólares: cierre $150 × 2,000,000 acciones = $300,000,000. Sirve para quedarse con las más líquidas.
export const obtenerVolumenes = async (tickers) => {
    llaves();
    const lista = [...new Set((tickers ?? []).map((t) => String(t).trim().toUpperCase()).filter(Boolean))];
    const salida = {};
    let primerError = null;
    let fallidos = 0;
    let lotes = 0;
    for (let i = 0; i < lista.length; i += EMPRESAS_POR_LOTE) {
        lotes++;
        const params = new URLSearchParams({ symbols: lista.slice(i, i + EMPRESAS_POR_LOTE).join(','), feed: 'iex' });
        try {
            const data = await fetchJson(`${config.ALPACA_DATA_URL}/v2/stocks/snapshots?${params}`);
            for (const [sym, snap] of Object.entries(data?.snapshots ?? data ?? {})) {
                const barra = snap?.prevDailyBar?.v > 0 ? snap.prevDailyBar : snap?.dailyBar;
                const precio = Number(snap?.latestTrade?.p ?? barra?.c);
                const volumenUsd = Number(barra?.c) * Number(barra?.v);
                salida[sym] = {
                    precio: Number.isFinite(precio) ? precio : null,
                    volumen_usd: Number.isFinite(volumenUsd) ? volumenUsd : 0,
                };
            }
        } catch (error) {
            primerError ??= error;
            fallidos++;
            console.warn(`obtenerVolumenes: falló un lote de ${EMPRESAS_POR_LOTE} empresas, se omite: ${error.message}`);
        }
    }
    if (lotes > 0 && fallidos === lotes && primerError) throw primerError;
    return salida;
};

/**
 * Datos de UNA empresa por su ticker. Regresa { symbol, name, exchange, tradable }.
 * Si Alpaca no la tiene → 404 (boom.notFound).
 */
export const obtenerActivo = async (ticker) => {
    llaves();
    const a = await fetchJson(`${config.ALPACA_TRADING_URL}/v2/assets/${encodeURIComponent(String(ticker).trim().toUpperCase())}`);
    return {
        symbol: String(a?.symbol ?? ticker).toUpperCase(),
        name: a?.name ?? '',
        exchange: a?.exchange ?? '',
        tradable: a?.tradable === true,
    };
};
