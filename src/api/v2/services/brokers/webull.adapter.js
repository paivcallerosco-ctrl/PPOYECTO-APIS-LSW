// =====================================================================================================
// ARCHIVO: services/brokers/webull.adapter.js  →  CONEXIÓN CON WEBULL (OPENAPI)
// GLOSARIO: App Key / App Secret = las "llaves" de Webull; firma (HMAC-SHA256) = un código que prueba que la petición la
//   mandaste tú; nonce = número que se usa una sola vez; sandbox = cuenta de práctica.
// =====================================================================================================
// Adaptador de Webull (Fase 7) con la MISMA interfaz que alpaca.adapter.js: con x-broker: webull cualquier ruta usa
// Webull sin cambiar los servicios. Recibe y regresa los datos con la forma de Alpaca y por dentro los traduce.
//
// Estado: Webull pide una cuenta de EE. UU. (teléfono de EE. UU.) para dar la App Key de su OpenAPI, así que el equipo
// NO lo ha podido probar contra Webull. Está construido con el SDK oficial de Python (webull-openapi-python-sdk 3.0.4)
// como referencia y probado contra un servidor de Webull SIMULADO.
//   - La firma (HMAC-SHA256) se comprobó contra firmas generadas con el código del SDK oficial: es exacta.
//   - Los nombres de los campos de las RESPUESTAS no vienen en el SDK: se leen con varios nombres posibles y están
//     marcados "SIN VERIFICAR".
//
// Seguridad:
//   - Sin WEBULL_APP_KEY / WEBULL_APP_SECRET → 503 "Webull no está configurado".
//   - Por defecto apunta al sandbox (paper). Con el host real, enviarOrden responde 403 salvo WEBULL_PERMITIR_REAL=true.
//   - Si Webull pide aprobar el acceso en su app (token 2FA), responde 503 con el paso a seguir.
import crypto from 'node:crypto';
import boom from '@hapi/boom';
import config from '../../../../config/config.js';
import { construirOCC, leerOCC } from '../../utils/occ.js';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
// Primer valor presente entre varios nombres posibles de un campo (los nombres de las respuestas no están verificados)
const campo = (obj, ...nombres) => {
    for (const n of nombres) if (obj?.[n] !== undefined && obj?.[n] !== null && obj?.[n] !== '') return obj[n];
    return null;
};
// Lista dentro de la respuesta: Webull puede responder [..] o { data: [..] } / { items: [..] } / { orders: [..] }
const lista = (r, ...claves) => {
    if (Array.isArray(r)) return r;
    for (const k of [...claves, 'data', 'items', 'list', 'result']) if (Array.isArray(r?.[k])) return r[k];
    if (r?.data && typeof r.data === 'object') return lista(r.data, ...claves);
    return [];
};

// ---------- Configuración ----------

const llaves = () => {
    if (!config.WEBULL_APP_KEY || !config.WEBULL_APP_SECRET) {
        throw boom.serverUnavailable('Webull no está configurado: faltan WEBULL_APP_KEY o WEBULL_APP_SECRET. Usa x-broker: alpaca.');
    }
};
const urlApi = () => String(config.WEBULL_API_URL || 'https://api.sandbox.webull.com').replace(/\/+$/, '');
const urlDatos = () => String(config.WEBULL_DATA_URL || urlApi()).replace(/\/+$/, '');
export const esSandbox = () => /sandbox/i.test(new URL(urlApi()).hostname);

// ---------- Firma (igual que default_signature_composer.py del SDK oficial) ----------

// Python quote(s, safe=''): solo letras, dígitos y - . _ ~ quedan sin codificar
const codificar = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// Regresa los headers firmados. ahora y nonce se pueden fijar (pruebas con las firmas del SDK oficial).
// firmar: 1) junta cabeceras + host + parámetros en orden alfabético, 2) si hay cuerpo le agrega su hash SHA-256,
//   3) firma ese texto con HMAC-SHA256 usando "AppSecret&" como llave y lo pasa a base64 [Webull, SDK oficial].
export const firmar = ({ host, ruta, query = {}, cuerpo = null, appKey, appSecret, ahora = new Date(), nonce = crypto.randomUUID() }) => {
    const headers = {
        'x-app-key': appKey,
        'x-timestamp': ahora.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'x-signature-version': '1.0',
        'x-signature-algorithm': 'HMAC-SHA256',
        'x-signature-nonce': nonce,
    };
    const params = { ...headers, host };
    for (const [k, v] of Object.entries(query ?? {})) {
        params[k] = params[k] !== undefined ? `${params[k]}&${v}` : String(v);
    }
    let texto = `${ruta}&${Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&')}`;
    if (cuerpo !== null) texto += `&${crypto.createHash('sha256').update(cuerpo, 'utf8').digest('hex').toUpperCase()}`;
    const firma = crypto.createHmac('sha256', `${appSecret}&`).update(codificar(texto), 'utf8').digest('base64');
    return { ...headers, 'x-signature': firma };
};

// ---------- Cliente HTTP ----------

let tokenAcceso = null; // { token, status } del 2FA de Webull (solo si la cuenta lo pide)
let tokenRevisado = null; // true/false: si Webull pide token (GET /openapi/config)
export const reiniciar = () => { tokenAcceso = null; tokenRevisado = null; cacheCuenta = null; cacheDatos.clear(); };

const pedirCrudoUnico = async (metodo, base, ruta, { query, body, version = 'v3', extra = {}, conToken = true } = {}) => {
    const url = new URL(`${base}${ruta}`);
    const q = Object.fromEntries(Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
    for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
    const cuerpo = body === undefined ? null : JSON.stringify(body);
    const firmados = firmar({ host: url.host, ruta, query: q, cuerpo, appKey: config.WEBULL_APP_KEY, appSecret: config.WEBULL_APP_SECRET });
    const timeout = Number(config.WEBULL_TIMEOUT_MS) > 0 ? Number(config.WEBULL_TIMEOUT_MS) : 15000;
    let res;
    try {
        res = await fetch(url, {
            method: metodo,
            headers: {
                ...firmados,
                'x-version': version,
                Accept: 'application/json',
                ...(cuerpo !== null ? { 'Content-Type': 'application/json' } : {}),
                ...(conToken && tokenAcceso?.status === 'NORMAL' ? { 'x-access-token': tokenAcceso.token } : {}),
                ...extra,
            },
            body: cuerpo ?? undefined,
            signal: AbortSignal.timeout(timeout),
        });
    } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') throw boom.badGateway(`Webull no respondió en ${timeout} ms.`);
        throw boom.badGateway(`No se pudo conectar con Webull: ${error.message}`);
    }
    const texto = await res.text().catch(() => '');
    let datos = {};
    try { datos = texto ? JSON.parse(texto) : {}; } catch { datos = { raw: texto }; }
    // 403 con error de permiso/suscripción = la cuenta no tiene ese dato contratado (opciones, noticias…): NO son las llaves
    const textoError = `${campo(datos, 'error_code', 'code') ?? ''} ${campo(datos, 'message', 'msg', 'error_msg', 'error') ?? ''}`;
    if (res.status === 403 && /permission|subscri|entitle|not.?allowed|no.?access|market.?data/i.test(textoError)) {
        throw boom.badGateway(`Webull: tu cuenta no tiene acceso a este dato (${textoError.trim() || 'HTTP 403'}). Revisa la suscripción de datos de mercado en Webull.`, { status: 403 });
    }
   if (res.status === 401 || res.status === 403) {
    tokenAcceso = null;

    const codigo = campo(datos, 'error_code', 'code');
    const motivo = campo(
        datos,
        'message',
        'msg',
        'error_msg',
        'error'
    );

    console.error('[WEBULL] Solicitud rechazada:', {
        metodo,
        host: url.host,
        ruta,
        httpStatus: res.status,
        codigo: codigo ?? 'SIN_CODIGO',
        motivo: motivo ?? 'SIN_MENSAJE',
    });

    throw boom.serverUnavailable(
        `Webull rechazó la solicitud (HTTP ${res.status}). ` +
        `Revisa la terminal del backend para identificar la causa.`
    );
}
    if (res.status === 429) throw boom.badGateway('Webull: demasiadas peticiones. Espera unos segundos.', { status: 429 });
    if (!res.ok) {
        const motivo = campo(datos, 'message', 'msg', 'error_msg', 'error') ?? `HTTP ${res.status}`;
        const codigo = campo(datos, 'error_code', 'code');
        throw boom.badGateway(`Webull: ${motivo}${codigo ? ` (${codigo})` : ''}`, { status: res.status });
    }
    return datos;
};

// Límite de peticiones simultáneas a Webull (la PWA lanza muchas a la vez) y reintento con espera ante 429.
// Cada reintento se vuelve a firmar (nuevo timestamp/nonce). Solo se reintentan lecturas (GET).
let enCurso = 0;
const cola = [];
// tomarCupo: máximo 3 peticiones a Webull al mismo tiempo (WEBULL_CONCURRENCIA); las demás esperan en la cola.
const tomarCupo = async () => {
    const max = Number(config.WEBULL_CONCURRENCIA) > 0 ? Number(config.WEBULL_CONCURRENCIA) : 3;
    if (enCurso >= max) await new Promise((r) => cola.push(r));
    else enCurso += 1;
};
const soltarCupo = () => {
    const siguiente = cola.shift();
    if (siguiente) siguiente(); // el cupo pasa directo al siguiente en espera
    else enCurso -= 1;
};
// pedirCrudo: si Webull responde 429 (demasiadas peticiones) se espera 1500 × 2^intento ms (máx. 8 s) y se reintenta,
//   hasta 5 veces y solo en lecturas (GET). Esto se llama "espera exponencial" (exponential backoff) [Práctica].
const pedirCrudo = async (metodo, base, ruta, opciones = {}) => {
    const reintentos = metodo === 'GET' ? 5 : 0;
    for (let intento = 0; ; intento += 1) {
        await tomarCupo();
        try {
            return await pedirCrudoUnico(metodo, base, ruta, opciones);
        } catch (error) {
            if (error.data?.status !== 429 || intento >= reintentos) throw error;
        } finally {
            soltarCupo();
        }
        await espera(Math.min(1500 * 2 ** intento, 8000)); // 1,5 s, 3 s, 6 s, 8 s, 8 s
    }
};

// Token 2FA: si Webull lo pide, se crea y el usuario lo aprueba en su app; mientras tanto se responde 503
const asegurarToken = async () => {
    if (tokenRevisado === null) {
        const cfg = await pedirCrudo('GET', urlApi(), '/openapi/config', { conToken: false });
        tokenRevisado = cfg?.token_check_enabled === true;
    }
    if (!tokenRevisado || tokenAcceso?.status === 'NORMAL') return;
    const r = tokenAcceso?.token
        ? await pedirCrudo('POST', urlApi(), '/auth/tokens/check', { body: { token: tokenAcceso.token }, conToken: false })
        : await pedirCrudo('POST', urlApi(), '/auth/tokens/create', { body: config.WEBULL_ACCESS_TOKEN ? { token: config.WEBULL_ACCESS_TOKEN } : {}, conToken: false });
    tokenAcceso = { token: r?.token ?? tokenAcceso?.token, status: r?.status };
    if (tokenAcceso.status === 'NORMAL') return;
    if (['INVALID', 'EXPIRED'].includes(tokenAcceso.status)) tokenAcceso = null;
    throw boom.serverUnavailable('Webull pide aprobar el acceso de la API: abre la app de Webull, aprueba la solicitud y repite la petición.');
};

// Caché corta de datos de mercado (GET): cadenas, volatilidad y actividad piden lo mismo de un ticker a la vez.
// Las peticiones idénticas en vuelo se comparten y el resultado vive WEBULL_CACHE_MS (30 s por defecto; 0 = sin caché).
// Los datos de Webull ya llegan con 15 min de retraso, así que 30 s no cambian nada. Cuentas/órdenes nunca se cachean.
const cacheDatos = new Map();
export const limpiarCacheWebull = () => cacheDatos.clear();
// pedirDatosConCache: guarda la respuesta 30,000 ms = 30 s; si piden lo mismo en ese tiempo se reutiliza.
const pedirDatosConCache = (ruta, opciones) => {
    const ttl = config.WEBULL_CACHE_MS !== undefined && config.WEBULL_CACHE_MS !== '' ? Number(config.WEBULL_CACHE_MS) : 30000;
    const ejecutar = () => pedirCrudo('GET', urlDatos(), ruta, opciones);
    if (!(ttl > 0)) return ejecutar();
    const clave = `${ruta}?${JSON.stringify(opciones.query ?? {})}`;
    const previo = cacheDatos.get(clave);
    if (previo && Date.now() - previo.t < ttl) return previo.promesa;
    const promesa = ejecutar();
    cacheDatos.set(clave, { t: Date.now(), promesa });
    promesa.catch(() => { if (cacheDatos.get(clave)?.promesa === promesa) cacheDatos.delete(clave); });
    return promesa;
};

const pedir = async (metodo, ruta, opciones = {}) => {
    llaves();
    await asegurarToken();
    if (metodo === 'GET' && opciones.datos) return pedirDatosConCache(ruta, opciones);
    return pedirCrudo(metodo, opciones.datos ? urlDatos() : urlApi(), ruta, opciones);
};

// Cuenta: WEBULL_ACCOUNT_ID o la primera de /trading/accounts/list
let cacheCuenta = null;
const cuentaId = async () => {
    llaves();
    if (config.WEBULL_ACCOUNT_ID) return String(config.WEBULL_ACCOUNT_ID);
    if (cacheCuenta) return cacheCuenta;
    const cuentas = lista(await pedir('GET', '/trading/accounts/list'), 'accounts');
    const id = campo(cuentas[0], 'account_id', 'accountId', 'id');
    if (!id) throw boom.serverUnavailable('Webull no regresó ninguna cuenta: pon WEBULL_ACCOUNT_ID en el .env.');
    cacheCuenta = String(id);
    return cacheCuenta;
};

// ---------- Traducciones ----------

// Status de Webull → status de Alpaca. SIN VERIFICAR: la lista exacta de Webull (se aceptan las variantes comunes)
export const estadoAlpaca = (status) => {
    const s = String(status ?? '').toUpperCase().replace(/[\s-]/g, '_');
    if (s === 'FILLED') return 'filled';
    if (['PARTIAL_FILLED', 'PARTIALLY_FILLED'].includes(s)) return 'partially_filled';
    if (['CANCELLED', 'CANCELED'].includes(s)) return 'canceled';
    if (['FAILED', 'REJECTED'].includes(s)) return 'rejected';
    if (s === 'EXPIRED') return 'expired';
    if (['PENDING_CANCEL', 'CANCELLING'].includes(s)) return 'pending_cancel';
    if (['PENDING', 'PENDING_SUBMIT', 'PENDING_NEW'].includes(s)) return 'pending_new';
    if (['SUBMITTED', 'WORKING', 'NEW', 'ACCEPTED'].includes(s)) return 'new';
    return s ? s.toLowerCase() : 'new';
};

const aOrdenAlpaca = (o = {}) => {
    const lleno = num(campo(o, 'filled_quantity', 'filled_qty', 'filledQuantity')) ?? 0;
    const precio = num(campo(o, 'filled_price', 'avg_filled_price', 'filled_avg_price', 'avg_price'));
    const pata = (o.legs ?? [])[0] ?? {};
    return {
        id: String(campo(o, 'client_order_id', 'order_id', 'id') ?? ''),
        client_order_id: campo(o, 'client_order_id') ?? null,
        order_id_webull: campo(o, 'order_id', 'id') ?? null,
        symbol: campo(o, 'symbol') ?? campo(pata, 'symbol') ?? null,
        side: campo(o, 'side') ? String(o.side).toLowerCase() : null,
        type: String(campo(o, 'order_type') ?? 'LIMIT').toUpperCase() === 'MARKET' ? 'market' : 'limit',
        qty: String(num(campo(o, 'quantity', 'total_quantity', 'qty')) ?? ''),
        filled_qty: String(lleno),
        filled_avg_price: precio !== null && lleno > 0 ? String(precio) : null,
        limit_price: campo(o, 'limit_price') != null ? String(o.limit_price) : null,
        status: estadoAlpaca(campo(o, 'status', 'order_status')),
        estado_webull: campo(o, 'status', 'order_status'),
    };
};

// OCC → pata de opción de Webull
const pataOpcion = (simbolo, side, cantidad) => {
    const o = leerOCC(simbolo);
    return {
        side,
        quantity: String(cantidad),
        symbol: o.ticker,
        strike_price: String(o.strike),
        option_expire_date: o.fecha_vencimiento,
        instrument_type: 'OPTION',
        option_type: o.tipo,
        market: 'US',
    };
};
const esOCC = (s) => /^[A-Z0-9.\-]+\d{6}[CP]\d{8}$/.test(String(s ?? '').toUpperCase());

// Estrategia de un mleg. Valores de option_strategy según la documentación de Webull:
// SINGLE, VERTICAL, STRADDLE, STRANGLE, CALENDAR, DIAGONAL, BUTTERFLY, CONDOR, IRON_BUTTERFLY, IRON_CONDOR.
// Si la combinación no es ninguna de esas, se rechaza aquí con un mensaje claro (Webull no acepta CUSTOM).
const estrategia = (legs) => {
    const p = legs.map((l) => leerOCC(l.symbol));
    const unicos = (k) => new Set(p.map((x) => x[k])).size;
    const venc = unicos('fecha_vencimiento');
    const strikes = [...new Set(p.map((x) => Number(x.strike)))].sort((a, b) => a - b);
    const calls = p.filter((x) => x.tipo === 'CALL').length;
    const puts = p.length - calls;
    if (p.length === 2) {
        if (calls === 1 && puts === 1) {
            if (venc !== 1) return null;
            return strikes.length === 1 ? 'STRADDLE' : 'STRANGLE';
        }
        if (venc === 1) return strikes.length === 2 ? 'VERTICAL' : null;
        return strikes.length === 1 ? 'CALENDAR' : 'DIAGONAL';
    }
    if (venc !== 1) return null;
    if (p.length === 3 && (calls === 3 || puts === 3) && strikes.length === 3) return 'BUTTERFLY';
    if (p.length === 4 && (calls === 4 || puts === 4) && strikes.length === 4) return 'CONDOR';
    if (p.length === 4 && calls === 2 && puts === 2) return strikes.length === 3 ? 'IRON_BUTTERFLY' : strikes.length === 4 ? 'IRON_CONDOR' : null;
    return null;
};

// Orden de Alpaca → orden de Webull (formato de /trading/orders/place v3 del SDK oficial)
export const traducirOrden = (orden) => {
    const tipo = String(orden.type ?? 'limit').toLowerCase() === 'market' ? 'MARKET' : 'LIMIT';
    const comun = {
        client_order_id: String(orden.client_order_id ?? crypto.randomUUID().replace(/-/g, '')),
        combo_type: 'NORMAL',
        order_type: tipo,
        quantity: String(orden.qty ?? 1),
        ...(tipo === 'LIMIT' ? { limit_price: Number(orden.limit_price).toFixed(2) } : {}),
        time_in_force: String(orden.time_in_force ?? 'day').toUpperCase(),
        entrust_type: 'QTY',
    };
    if (tipo === 'LIMIT' && !Number.isFinite(Number(orden.limit_price))) throw boom.badRequest('Webull: la orden límite necesita limit_price.');

    if (String(orden.order_class).toLowerCase() === 'mleg') {
        const legs = orden.legs ?? [];
        if (legs.length < 2) throw boom.badRequest('Webull: una orden mleg necesita al menos dos patas.');
        // SIN VERIFICAR: en combos, Webull podría querer el precio siempre positivo con side BUY (débito) / SELL (crédito)
        const precio = Number(orden.limit_price);
        const opcionEstrategia = estrategia(legs);
        if (!opcionEstrategia) throw boom.badRequest('Webull: esta combinación de patas no es una estrategia que Webull acepte (vertical, straddle, strangle, calendar, diagonal, butterfly, condor, iron butterfly o iron condor).');
        return {
            ...comun,
            ...(tipo === 'LIMIT' ? { limit_price: Math.abs(precio).toFixed(2) } : {}),
            side: precio < 0 ? 'SELL' : 'BUY',
            option_strategy: opcionEstrategia,
            legs: legs.map((l) => pataOpcion(l.symbol, String(l.side).toUpperCase() === 'SELL' ? 'SELL' : 'BUY', l.ratio_qty ?? 1)),
        };
    }
    const side = String(orden.side).toLowerCase() === 'sell' ? 'SELL' : 'BUY';
    if (esOCC(orden.symbol)) {
        return {
            ...comun,
            side,
            option_strategy: 'SINGLE',
            ...(orden.position_intent ? { position_intent: String(orden.position_intent).toUpperCase() } : {}),
            legs: [pataOpcion(orden.symbol, side, orden.qty ?? 1)],
        };
    }
    return { ...comun, side, symbol: String(orden.symbol).toUpperCase(), instrument_type: 'EQUITY', market: 'US' };
};

// ---------- Interfaz (misma que alpaca.adapter.js) ----------

export const obtenerCuenta = async () => {
    const id = await cuentaId();
    const b = await pedir('GET', '/trading/assets/balances/get', { query: { account_id: id } });
    // SIN VERIFICAR: nombres de los campos del saldo; puede venir plano o dentro de account_currency_assets
    const fuente = { ...(b?.data ?? b), ...((b?.account_currency_assets ?? b?.data?.account_currency_assets ?? [])[0] ?? {}) };
    const valor = (...n) => String(num(campo(fuente, ...n)) ?? 0);
    return {
        id,
        account_number: id,
        status: null,
        broker: 'webull',
        paper: esSandbox(),
        currency: campo(fuente, 'currency', 'total_asset_currency') ?? 'USD',
        buying_power: valor('buying_power', 'day_buying_power', 'cash_power'),
        options_buying_power: valor('option_buying_power', 'options_buying_power', 'buying_power', 'cash_power'),
        cash: valor('cash_balance', 'total_cash_balance', 'settled_cash'),
        equity: valor('net_liquidation_value', 'net_liquidation', 'total_asset', 'total_net_liquidation_value'),
        portfolio_value: valor('total_market_value', 'net_liquidation_value', 'total_asset'),
    };
};

// SIN VERIFICAR: campos de cada posición; se aceptan varios nombres
export const obtenerPosiciones = async () => {
    const id = await cuentaId();
    const filas = lista(await pedir('GET', '/trading/assets/positions/list', { query: { account_id: id } }), 'holdings', 'positions');
    const salida = [];
    for (const p of filas) {
        const piezas = Array.isArray(p.legs) && p.legs.length ? p.legs : [p];
        for (const x of piezas) {
            const cantidad = num(campo(x, 'quantity', 'qty', 'position')) ?? 0;
            if (cantidad === 0) continue;
            const tipoInstr = String(campo(x, 'instrument_type', 'asset_type') ?? '').toUpperCase();
            const esOpcion = tipoInstr === 'OPTION' || campo(x, 'option_type') !== null;
            let symbol = String(campo(x, 'symbol', 'ticker') ?? '').toUpperCase();
            if (esOpcion && !esOCC(symbol)) {
                try {
                    symbol = construirOCC({
                        ticker: symbol,
                        fecha_vencimiento: `${String(campo(x, 'option_expire_date', 'expire_date', 'expiration_date')).slice(0, 10)}T00:00:00Z`,
                        tipo: String(campo(x, 'option_type')).toUpperCase(),
                        strike: num(campo(x, 'strike_price', 'strike')),
                    });
                } catch { /* se deja el símbolo como viene */ }
            }
            const lado = String(campo(x, 'side', 'position_side') ?? '').toUpperCase();
            const firmada = lado === 'SHORT' || lado === 'SELL' ? -Math.abs(cantidad) : cantidad;
            salida.push({
                symbol,
                asset_class: esOpcion ? 'us_option' : 'us_equity',
                qty: String(firmada),
                side: firmada < 0 ? 'short' : 'long',
                avg_entry_price: String(num(campo(x, 'cost_price', 'avg_cost', 'average_cost')) ?? 0),
                current_price: String(num(campo(x, 'last_price', 'market_price', 'price')) ?? 0),
                market_value: String(num(campo(x, 'market_value')) ?? 0),
                unrealized_pl: String(num(campo(x, 'unrealized_profit_loss', 'unrealized_pl')) ?? 0),
            });
        }
    }
    return salida;
};

// Webull identifica cada orden por el client_order_id: el "id" que regresa este adaptador ES el client_order_id
export const consultarOrden = async (id) => {
    const cuenta = await cuentaId();
    const r = await pedir('GET', '/trading/orders/get', { query: { account_id: cuenta, client_order_id: id } });
    const o = lista(r, 'orders')[0] ?? (r?.client_order_id ? r : null);
    if (!o) throw boom.notFound(`Webull no tiene la orden ${id}.`);
    return aOrdenAlpaca({ client_order_id: id, ...o });
};

export const consultarOrdenPorClienteId = (clientOrderId) => consultarOrden(clientOrderId);

export const listarOrdenes = async ({ status = 'open', limit } = {}) => {
    const cuenta = await cuentaId();
    const ruta = status === 'open' ? '/trading/orders/open-orders/list' : '/trading/orders/historical-orders/list';
    const r = await pedir('GET', ruta, { query: { account_id: cuenta, page_size: limit ? Math.min(Number(limit), 100) : 100 } });
    let ordenes = lista(r, 'orders').map(aOrdenAlpaca);
    const cerradas = ['filled', 'canceled', 'rejected', 'expired'];
    if (status === 'closed') ordenes = ordenes.filter((o) => cerradas.includes(o.status));
    return limit ? ordenes.slice(0, Number(limit)) : ordenes;
};

export const enviarOrden = async (orden) => {
    llaves();
    if (!esSandbox() && !(config.WEBULL_PERMITIR_REAL === true || config.WEBULL_PERMITIR_REAL === 'true')) {
        throw boom.forbidden('Webull: WEBULL_API_URL no es el sandbox (paper). Por seguridad esta API no manda órdenes a cuentas reales.');
    }
    const cuenta = await cuentaId();
    const nueva = traducirOrden(orden);
    const categoria = nueva.legs ? 'US_OPTION' : 'US_EQUITY';
    const r = await pedir('POST', '/trading/orders/place', { body: { account_id: cuenta, new_orders: [nueva] }, extra: { category: categoria } });
    const fila = lista(r, 'orders')[0] ?? r ?? {};
    return {
        id: nueva.client_order_id,
        client_order_id: nueva.client_order_id,
        order_id_webull: campo(fila, 'order_id', 'id'),
        symbol: orden.symbol ?? null,
        qty: nueva.quantity,
        status: estadoAlpaca(campo(fila, 'status', 'order_status') ?? 'SUBMITTED'),
    };
};

export const cancelarOrden = async (id) => {
    const cuenta = await cuentaId();
    await pedir('POST', '/trading/orders/cancel', { body: { account_id: cuenta, client_order_id: String(id) } });
    return { id, cancelada: true };
};

export const obtenerActividades = async () => {
    llaves();
    throw boom.notImplemented('Webull: las asignaciones/expiraciones automáticas solo están con Alpaca. Revisa tus posiciones en Webull y usa /avanzar a mano.');
};

// Snapshots de opciones por símbolo OCC (máximo 20 por petición)
const snapshotsOpciones = async (simbolos) => {
    const salida = {};
    for (let i = 0; i < simbolos.length; i += 20) {
        const lote = simbolos.slice(i, i + 20);
        const r = await pedir('GET', '/market-data/options/snapshots/list', { query: { symbols: lote.join(','), category: 'US_OPTION' }, datos: true });
        for (const s of lista(r, 'snapshots')) {
            const sym = String(campo(s, 'symbol') ?? '').toUpperCase();
            if (sym) salida[sym] = s;
        }
        if (i + 20 < simbolos.length) await espera(Number(config.WEBULL_PAUSA_MS) >= 0 ? Number(config.WEBULL_PAUSA_MS) : 250);
    }
    return salida;
};

// Verificado con datos reales (sandbox): bid, ask, price, delta, gamma, theta, vega, volume e imp_vol (IV en decimal, ej. 0.4959).
const aSnapshotAlpaca = (s = {}) => {
    const bp = num(campo(s, 'bid', 'bid_price'));
    const ap = num(campo(s, 'ask', 'ask_price'));
    const p = num(campo(s, 'price', 'last_price', 'close'));
    const greeks = {
        delta: num(campo(s, 'delta')), gamma: num(campo(s, 'gamma')), theta: num(campo(s, 'theta')), vega: num(campo(s, 'vega')),
    };
    let iv = num(campo(s, 'imp_vol', 'implied_volatility', 'iv'));
    if (iv !== null && iv > 3) iv /= 100; // si viniera en porcentaje
    const snap = { latestQuote: { bp: bp ?? 0, ap: ap ?? 0 } };
    if (p !== null) snap.latestTrade = { p };
    if (Object.values(greeks).some((g) => g !== null)) snap.greeks = greeks;
    if (iv !== null) snap.impliedVolatility = iv;
    const volumen = num(campo(s, 'volume'));
    if (volumen !== null) snap.dailyBar = { v: volumen };
    const oi = num(campo(s, 'open_interest'));
    if (oi !== null) snap.openInterest = oi; // Webull lo trae en el snapshot (Alpaca lo da aparte)
    return snap;
};

export const obtenerCadena = async (ticker, { vencimiento, vencimiento_desde, vencimiento_hasta, tipo, strike_gte, strike_lte } = {}) => {
    llaves();
    const t = String(ticker ?? '').toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    // Doc oficial: start_date es la fecha EXACTA de vencimiento. Con un rango (desde/hasta) no se manda fecha: se piden
    // los contratos del subyacente y aquí se quedan los que vencen dentro del rango.
    const query = {
        category: 'US_OPTION',
        underlying_symbols: t,
        start_date: vencimiento ?? undefined,
        end_date: vencimiento ?? undefined,
        option_type: tipo ? String(tipo).toUpperCase() : undefined,
        strike_price_gte: strike_gte,
        strike_price_lte: strike_lte,
    };
    const desdeF = vencimiento ? null : (vencimiento_desde ? String(vencimiento_desde).slice(0, 10) : null);
    const hastaF = vencimiento ? null : (vencimiento_hasta ? String(vencimiento_hasta).slice(0, 10) : null);
    const enRango = (c) => {
        const f = String(campo(c, 'expiration_date', 'expire_date', 'option_expire_date') ?? '').slice(0, 10);
        if (!f) return true;
        if (desdeF && f < desdeF) return false;
        if (hastaF && f > hastaF) return false;
        return true;
    };
    const maximo = Number(config.WEBULL_MAX_CONTRATOS) > 0 ? Number(config.WEBULL_MAX_CONTRATOS) : 200;
    // Webull lista los contratos de menor a mayor strike y aquí se corta en `maximo`: sin filtro de strike, una cadena
    // grande (ej. TSLA) dejaría fuera los strikes cercanos al precio. Se acota a ±35 % del precio actual.
    if (strike_gte === undefined && strike_lte === undefined) {
        try {
            const spot = (await obtenerSpot([t]))[t];
            if (Number.isFinite(spot) && spot > 0) {
                query.strike_price_gte = Math.floor(spot * 0.65);
                query.strike_price_lte = Math.ceil(spot * 1.35);
            }
        } catch { /* sin spot: se pide la cadena completa */ }
    }
    const simbolos = [];
    const paginas = vencimiento ? 10 : 40; // sin fecha exacta llegan todos los vencimientos: hay que recorrer más páginas
    for (let pagina = 0; pagina < paginas && simbolos.length < maximo; pagina++) {
        const r = await pedir('GET', '/trading/instruments/options/contracts/list', { query });
        for (const c of lista(r, 'contracts', 'instruments').filter(enRango)) {
            let sym = String(campo(c, 'symbol', 'option_symbol') ?? '').toUpperCase();
            if (!esOCC(sym)) {
                try {
                    sym = construirOCC({
                        ticker: campo(c, 'underlying_symbol', 'root_symbol') ?? t,
                        fecha_vencimiento: `${String(campo(c, 'expire_date', 'option_expire_date', 'expiration_date')).slice(0, 10)}T00:00:00Z`,
                        tipo: String(campo(c, 'option_type')).toUpperCase(),
                        strike: num(campo(c, 'strike_price', 'strike')),
                    });
                } catch { continue; }
            }
            simbolos.push(sym);
        }
        const siguiente = campo(r, 'next_pagination_key', 'pagination_key', 'next_page_token');
        if (!siguiente) break;
        query.pagination_key = siguiente;
    }
    const unicos = [...new Set(simbolos)].slice(0, maximo);
    const datos = await snapshotsOpciones(unicos);
    const snapshots = {};
    for (const s of unicos) snapshots[s] = aSnapshotAlpaca(datos[s]);
    return { snapshots };
};

export const obtenerSpot = async (tickers) => {
    llaves();
    const listaT = (Array.isArray(tickers) ? tickers : [tickers]).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (!listaT.length) return {};
    const out = {};
    for (let i = 0; i < listaT.length; i += 20) {
        const r = await pedir('GET', '/market-data/stocks/snapshots/list', { query: { symbols: listaT.slice(i, i + 20).join(','), category: 'US_STOCK' }, datos: true });
        for (const s of lista(r, 'snapshots')) {
            const sym = String(campo(s, 'symbol') ?? '').toUpperCase();
            const bid = num(campo(s, 'bid', 'bid_price'));
            const ask = num(campo(s, 'ask', 'ask_price'));
            out[sym] = num(campo(s, 'price', 'last_price', 'close')) ?? (bid !== null && ask !== null ? (bid + ask) / 2 : null);
        }
    }
    return out;
};

// Barras diarias → { AAPL: [{ t, o, h, l, c, v }] }.
// Doc oficial (POST /market-data/stocks/bars/list): máximo 20 símbolos por petición, count entero hasta 1200,
// respuesta { result: [{ symbol, result: [{ time, open, high, low, close, volume }] }] } con números en texto.
// 20 símbolos por petición: es el máximo que acepta Webull.
const MAX_SIMBOLOS_BARRAS = 20;
export const obtenerBars = async ({ symbols, limit = 25 } = {}) => {
    llaves();
    const listaT = [...new Set((Array.isArray(symbols) ? symbols : [symbols]).map((x) => String(x).trim().toUpperCase()).filter(Boolean))];
    const salida = {};
    if (!listaT.length) return salida;
    const cuantas = Math.min(Math.max(Number(limit) || 25, 1), 1200);
    const errores = [];
    for (let i = 0; i < listaT.length; i += MAX_SIMBOLOS_BARRAS) {
      const lote = listaT.slice(i, i + MAX_SIMBOLOS_BARRAS);
      try {
        const r = await pedir('POST', '/market-data/stocks/bars/list', {
            body: { symbols: lote, category: 'US_STOCK', timespan: 'D', count: cuantas }, datos: true,
        });
        for (const grupo of lista(r, 'bars')) {
            const sym = String(campo(grupo, 'symbol') ?? '').toUpperCase();
            const barras = lista(grupo, 'result', 'bars', 'data');
            salida[sym] = barras.map((b) => ({
                t: new Date(isNaN(Number(campo(b, 'time', 't', 'timestamp'))) ? campo(b, 'time', 't', 'timestamp') : Number(campo(b, 'time', 't', 'timestamp'))).toISOString(),
                o: num(campo(b, 'open', 'o')), h: num(campo(b, 'high', 'h')), l: num(campo(b, 'low', 'l')),
                c: num(campo(b, 'close', 'c')), v: num(campo(b, 'volume', 'v')),
            })).filter((b) => b.c > 0).sort((a, b) => a.t.localeCompare(b.t)).slice(-cuantas);
        }
      } catch (error) {
        errores.push(error);
        console.warn(`Webull obtenerBars (${lote.length} símbolos): ${error.message}`);
      }
    }
    // Si TODOS los lotes fallaron se avisa (así el respaldo de Alpaca entra y el diagnóstico ve el motivo real)
    if (errores.length && !Object.keys(salida).length) throw errores[0];
    return salida;
};


// =====================================================
// NOTICIAS DE WEBULL
// Endpoint: GET /market-data/news/stock-news/list
// Incluye sentimiento y paginación mediante pagination_key.
// =====================================================

export const obtenerNoticias = async ({
    symbols,
    horas = 72,
    sentiment,
} = {}) => {
    llaves();

    const listaT = [
        ...new Set(
            (Array.isArray(symbols) ? symbols : [symbols])
                .map((x) => String(x ?? '').trim().toUpperCase())
                .filter(Boolean)
        )
    ];

    if (!listaT.length) return [];

    // Validar sentimiento
    const sentimiento = sentiment
        ? String(sentiment).toUpperCase()
        : undefined;

    if (
        sentimiento &&
        !['POSITIVE', 'NEGATIVE', 'NEUTRAL'].includes(sentimiento)
    ) {
        throw boom.badRequest(
            'Sentiment debe ser POSITIVE, NEGATIVE o NEUTRAL.'
        );
    }

    // Fecha mínima de consulta
    const desde = Number(horas) > 0
        ? Date.now() - Number(horas) * 60 * 60 * 1000
        : null;

    const salida = [];
    const noticiasRegistradas = new Set();

    // Evita recorrer páginas indefinidamente
    const MAX_PAGINAS = Number(config.WEBULL_MAX_PAGINAS_NOTICIAS) > 0
        ? Number(config.WEBULL_MAX_PAGINAS_NOTICIAS)
        : 20;

    for (const ticker of listaT) {

        let paginationKey = undefined;
        const cursoresUsados = new Set();

        for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {

            const query = {
                symbol: ticker,
                category: 'US_STOCK',
                sentiment: sentimiento,
                pagination_key: paginationKey,
            };

            let respuesta;

            try {
                respuesta = await pedir(
                    'GET',
                    '/market-data/news/stock-news/list',
                    {
                        query,
                        datos: true,
                    }
                );

            } catch (error) {

                const status =
                    error.data?.status ??
                    error.output?.statusCode;

                if (status === 404) {
                    throw boom.notImplemented(
                        'Webull no ofrece noticias en este entorno. Comprueba que el endpoint de noticias esté habilitado para tu aplicación y entorno.'
                    );
                }

                throw error;
            }

            // La documentación especifica que las noticias
            // llegan dentro de data.
            const noticias = lista(respuesta, 'data', 'news');

            for (const noticia of noticias) {

                const id = String(
                    campo(noticia, 'news_id', 'id') ??
                    campo(noticia, 'url') ??
                    `${ticker}-${campo(noticia, 'title')}-${campo(noticia, 'publish_time')}`
                );

                // Evitar duplicados
                if (noticiasRegistradas.has(id)) continue;

                noticiasRegistradas.add(id);

                const fechaOriginal = campo(
                    noticia,
                    'publish_time',
                    'news_time',
                    'created_at',
                    'time'
                );

                let timestamp = null;

                if (fechaOriginal !== null) {
                    const numerico = Number(fechaOriginal);

                    if (Number.isFinite(numerico)) {
                        // Convertir segundos Unix a milisegundos
                        timestamp = Math.abs(numerico) < 1e12
                            ? numerico * 1000
                            : numerico;
                    } else {
                        timestamp = Date.parse(fechaOriginal);
                    }
                }

                // Filtrar por antigüedad cuando se especifica
                if (
                    desde !== null &&
                    Number.isFinite(timestamp) &&
                    timestamp < desde
                ) {
                    continue;
                }

                const relacionados = Array.isArray(
                    noticia.related_symbols
                )
                    ? noticia.related_symbols.map(
                        (s) => String(s).toUpperCase()
                    )
                    : [];

                salida.push({
                    id: campo(noticia, 'news_id', 'id'),
                    titular: campo(noticia, 'title', 'headline') ?? '',
                    resumen: campo(noticia, 'summary', 'content') ?? '',
                    fuente: campo(noticia, 'source', 'source_name'),
                    url: campo(noticia, 'url', 'news_url'),
                    fecha: Number.isFinite(timestamp)
                        ? new Date(timestamp).toISOString()
                        : null,

                    // Datos adicionales de Webull
                    sentiment: campo(noticia, 'sentiment'),
                    related_symbols: relacionados,

                    // Mantener compatibilidad con Alpaca
                    tickers: [
                        ...new Set([ticker, ...relacionados])
                    ],
                });
            }

            // Obtener el cursor para la siguiente página
            const siguienteCursor = campo(
                respuesta,
                'pagination_key'
            );

            // Ya no existen más páginas
            if (!siguienteCursor) break;

            // Evitar ciclos de paginación
            if (cursoresUsados.has(siguienteCursor)) break;

            cursoresUsados.add(siguienteCursor);
            paginationKey = siguienteCursor;
        }
    }

    // Ordenar de la noticia más reciente a la más antigua
    return salida.sort(
        (a, b) =>
            (Date.parse(b.fecha) || 0) -
            (Date.parse(a.fecha) || 0)
    );
};

// Dividendos en efectivo, con la misma forma que los de Alpaca ({ ex_date, payable_date, record_date, rate }).
// GET /market-data/fundamentals/dividend-calendars/list (verificado con AAPL en el sandbox).
export const obtenerDividendos = async (ticker, { desde, hasta } = {}) => {
    llaves();
    const t = String(ticker ?? '').trim().toUpperCase();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    const r = await pedir('GET', '/market-data/fundamentals/dividend-calendars/list', { query: { symbol: t, category: 'US_STOCK' }, datos: true });
    return lista(r)
        .filter((d) => (campo(d, 'div_type') ?? 'CASH_DIVIDEND') === 'CASH_DIVIDEND' && campo(d, 'ex_div_date'))
        .map((d) => ({
            symbol: t,
            ex_date: String(campo(d, 'ex_div_date')).slice(0, 10),
            payable_date: campo(d, 'pay_date'),
            record_date: campo(d, 'record_date'),
            rate: num(campo(d, 'amount')),
        }))
        .filter((d) => (!desde || d.ex_date >= desde) && (!hasta || d.ex_date <= hasta));
};
