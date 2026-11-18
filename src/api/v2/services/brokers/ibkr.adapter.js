// =====================================================================================================
// ARCHIVO: services/brokers/ibkr.adapter.js  →  CONEXIÓN CON INTERACTIVE BROKERS (IBKR)
// GLOSARIO: conid = número con el que IBKR identifica cada contrato (acción u opción); "gateway" = programa de IBKR que
//   corre en tu computadora y hace de puente; snapshot = foto del precio en este momento.
// =====================================================================================================
// Adaptador de Interactive Brokers (Fase 7) con la MISMA interfaz que alpaca.adapter.js: con x-broker: ibkr cualquier
// ruta usa IBKR sin cambiar los servicios. Recibe y regresa los datos con la forma de Alpaca (símbolos OCC, status en
// minúsculas, { snapshots: { OCC: { latestQuote, greeks, impliedVolatility } } }, etc.) y por dentro los traduce.
//
// Cómo se conecta: IBKR no da llaves; se usa el "Client Portal Gateway" (programa Java de IBKR) corriendo en la misma
// computadora que esta API. Tú inicias sesión en https://localhost:5000 con tu usuario PAPER y el gateway deja pasar
// las peticiones. Este adaptador solo habla con ese gateway (IBKR_GATEWAY_URL).
//
// Seguridad:
//   - Sin IBKR_ACCOUNT_ID → 503 "IBKR no está configurado" (igual que Alpaca sin llaves).
//   - Gateway apagado o sin sesión iniciada → 503 con el paso a seguir.
//   - Solo cuentas paper (las de IBKR empiezan con "DU"): con otra cuenta, enviarOrden responde 403 y no manda nada.
//   - El gateway usa un certificado autofirmado: la verificación TLS se apaga SOLO si el gateway está en localhost.
//
// Lo que NO se ha probado contra IBKR real (falta una cuenta paper con acceso a la API) está marcado con "SIN VERIFICAR".
import http from 'node:http';
import https from 'node:https';
import boom from '@hapi/boom';
import config from '../../../../config/config.js';
import { construirOCC, leerOCC } from '../../utils/occ.js';

// conid "genérico" que IBKR usa para armar spreads en dólares (combo con conidex "28812380;;;conid/ratio,...")
const CONID_SPREAD_USD = '28812380';

// Campos del snapshot de market data (verificados en la referencia oficial de la Web API)
// CAMPO: IBKR pide los datos por número de campo: 31 = último precio, 84 = bid, 86 = ask, 7308-7311 = delta, gamma,
//   theta y vega, 7633 = volatilidad implícita (números de la documentación oficial de la Web API).
const CAMPO = { ultimo: '31', bid: '84', ask: '86', delta: '7308', gamma: '7309', theta: '7310', vega: '7311', iv: '7633' };
const CAMPOS_OPCION = Object.values(CAMPO).join(',');

const MESES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    // IBKR manda números como texto y a veces con prefijo ("C172.45" = cierre anterior, "H" = suspendida)
    const n = Number(String(v).replace(/[^0-9.\-eE]/g, ''));
    return Number.isFinite(n) ? n : null;
};

// ---------- Configuración ----------

const base = () => String(config.IBKR_GATEWAY_URL || 'https://localhost:5000/v1/api').replace(/\/+$/, '');
const cuenta = () => {
    if (!config.IBKR_ACCOUNT_ID) {
        throw boom.serverUnavailable('IBKR no está configurado: falta IBKR_ACCOUNT_ID (tu cuenta paper, empieza con DU). Usa x-broker: alpaca.');
    }
    return String(config.IBKR_ACCOUNT_ID).trim();
};
export const esPaper = (id) => /^DU/i.test(String(id ?? ''));
const esLocal = (host) => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(String(host).toLowerCase());

// ---------- Cliente HTTP del gateway ----------

// Máximo ~10 peticiones por segundo (límite global del gateway; si se pasa, IBKR responde 429 y castiga la IP)
let siguienteTurno = 0;
// turno: separa las peticiones. mínimo = 1000 ms / 9 peticiones por segundo ≈ 111 ms entre una y otra (por debajo del
//   límite de 10 por segundo de IBKR).
const turno = async () => {
    const minimo = 1000 / (Number(config.IBKR_PETICIONES_POR_SEG) > 0 ? Number(config.IBKR_PETICIONES_POR_SEG) : 9);
    const ahora = Date.now();
    const mio = Math.max(ahora, siguienteTurno);
    siguienteTurno = mio + minimo;
    if (mio > ahora) await espera(mio - ahora);
};

// Se usa http/https de Node (no fetch) porque fetch no permite aceptar el certificado autofirmado del gateway
const pedir = async (metodo, ruta, { query, body } = {}) => {
    const url = new URL(`${base()}${ruta}`);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const verificarTls = config.IBKR_VERIFICAR_TLS === true || config.IBKR_VERIFICAR_TLS === 'true';
    if (url.protocol === 'https:' && !verificarTls && !esLocal(url.hostname)) {
        throw boom.serverUnavailable(
            `IBKR: el gateway (${url.hostname}) no está en localhost. Solo se acepta el certificado autofirmado en localhost; `
            + 'pon IBKR_VERIFICAR_TLS=true si el gateway tiene un certificado válido.'
        );
    }
    const timeout = Number(config.IBKR_TIMEOUT_MS) > 0 ? Number(config.IBKR_TIMEOUT_MS) : 15000;
    const datos = body === undefined ? null : JSON.stringify(body);

    await turno();
    const { status, texto } = await new Promise((resolve, reject) => {
        const cliente = url.protocol === 'https:' ? https : http;
        const req = cliente.request(url, {
            method: metodo,
            rejectUnauthorized: verificarTls,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'options-pwa-api',
                ...(datos ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } : {}),
            },
        }, (res) => {
            let t = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { t += c; });
            res.on('end', () => resolve({ status: res.statusCode, texto: t }));
            res.on('error', reject);
        });
        req.setTimeout(timeout, () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
        req.on('error', reject);
        if (datos) req.write(datos);
        req.end();
    }).catch((error) => {
        if (['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH'].includes(error.code)) {
            throw boom.serverUnavailable(
                `IBKR: el Client Portal Gateway no está corriendo en ${url.origin}. Arráncalo (bin\\run.bat root\\conf.yaml) `
                + `e inicia sesión con tu usuario paper en ${url.origin}.`
            );
        }
        if (error.code === 'ETIMEDOUT') throw boom.badGateway(`IBKR no respondió en ${timeout} ms.`);
        throw boom.badGateway(`No se pudo conectar con el gateway de IBKR: ${error.message}`);
    });

    let cuerpo = {};
    try { cuerpo = texto ? JSON.parse(texto) : {}; } catch { cuerpo = { raw: texto }; }

    if (status === 401) {
        throw boom.serverUnavailable(`IBKR: no hay sesión iniciada en el gateway. Entra a ${url.origin} e inicia sesión con tu usuario paper.`);
    }
    if (status === 429) throw boom.badGateway('IBKR: demasiadas peticiones (límite del gateway). Espera unos segundos.');
    const motivo = cuerpo?.error ?? cuerpo?.message ?? null;
    if (status >= 400 || (motivo && !Array.isArray(cuerpo))) {
        throw boom.badGateway(`IBKR: ${motivo ?? `HTTP ${status}`}`);
    }
    return cuerpo;
};

// ---------- Contratos (conid) ----------

const cacheAccion = new Map();   // TICKER → { conid, meses: ['NOV26', ...] }
const cacheOpcion = new Map();   // OCC → conid
const cacheContratos = new Map(); // `${conid}|${mes}|${strike}|${right}` → [{ conid, maturityDate }]

export const limpiarCache = () => { cacheAccion.clear(); cacheOpcion.clear(); cacheContratos.clear(); };

const mesIbkr = (fecha) => {
    const d = new Date(`${String(fecha).slice(0, 10)}T00:00:00Z`);
    return `${MESES[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(-2)}`;
};
const fechaDe = (yyyymmdd) => {
    const s = String(yyyymmdd ?? '').replace(/-/g, '');
    return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};

const accion = async (ticker) => {
    const t = String(ticker ?? '').toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    if (cacheAccion.has(t)) return cacheAccion.get(t);
    const lista = await pedir('GET', '/iserver/secdef/search', { query: { symbol: t, secType: 'STK' } });
    const r = (Array.isArray(lista) ? lista : []).find((x) => String(x.symbol).toUpperCase() === t) ?? (Array.isArray(lista) ? lista[0] : null);
    if (!r?.conid) throw boom.notFound(`IBKR no encontró la acción ${t}.`);
    const opt = (r.sections ?? []).find((s) => s.secType === 'OPT');
    const info = { conid: String(r.conid), meses: String(opt?.months ?? '').split(';').map((m) => m.trim()).filter(Boolean) };
    cacheAccion.set(t, info);
    return info;
};

// Contratos de opción de un strike y tipo en un mes (un mes puede traer varios vencimientos: semanales)
const contratosDe = async (conid, mes, strike, right) => {
    const clave = `${conid}|${mes}|${strike}|${right}`;
    if (cacheContratos.has(clave)) return cacheContratos.get(clave);
    const lista = await pedir('GET', '/iserver/secdef/info', {
        query: { conid, sectype: 'OPT', month: mes, exchange: 'SMART', strike, right },
    });
    const salida = (Array.isArray(lista) ? lista : [])
        .map((c) => ({ conid: String(c.conid), vencimiento: fechaDe(c.maturityDate), strike: num(c.strike) ?? Number(strike), right }))
        .filter((c) => c.conid && c.vencimiento);
    cacheContratos.set(clave, salida);
    return salida;
};

// OCC (AAPL261218C00110000) → conid del contrato en IBKR
export const conidDeOCC = async (occ) => {
    const s = String(occ).toUpperCase();
    if (cacheOpcion.has(s)) return cacheOpcion.get(s);
    const o = leerOCC(s);
    const { conid } = await accion(o.ticker);
    const right = o.tipo === 'CALL' ? 'C' : 'P';
    const c = (await contratosDe(conid, mesIbkr(o.fecha_vencimiento), o.strike, right)).find((x) => x.vencimiento === o.fecha_vencimiento);
    if (!c) throw boom.notFound(`IBKR no tiene el contrato ${s} (${o.ticker} ${o.tipo} ${o.strike} vence ${o.fecha_vencimiento}).`);
    cacheOpcion.set(s, c.conid);
    return c.conid;
};

// Acepta OCC (opción) o ticker (acción)
const conidDe = async (simbolo) => {
    const s = String(simbolo ?? '').toUpperCase().trim();
    if (/^[A-Z0-9.\-]+\d{6}[CP]\d{8}$/.test(s)) return conidDeOCC(s);
    return (await accion(s)).conid;
};

// ---------- Market data ----------

// Snapshot de varios conids. La PRIMERA petición de un conid no trae datos (pre-flight: solo abre la suscripción),
// así que se repite hasta que lleguen precios o se acaben los intentos.
// snapshot: de 50 en 50 conids; hasta 4 intentos con 500 ms de espera (la primera respuesta suele venir vacía).
const snapshot = async (conids, campos) => {
    const salida = {};
    const unicos = [...new Set(conids.map(String))];
    for (let i = 0; i < unicos.length; i += 50) {
        const lote = unicos.slice(i, i + 50);
        let faltan = lote;
        const intentos = Number(config.IBKR_SNAPSHOT_INTENTOS) > 0 ? Number(config.IBKR_SNAPSHOT_INTENTOS) : 4;
        for (let intento = 0; intento < intentos && faltan.length; intento++) {
            if (intento > 0) await espera(Number(config.IBKR_SNAPSHOT_ESPERA_MS) >= 0 ? Number(config.IBKR_SNAPSHOT_ESPERA_MS) : 500);
            const data = await pedir('GET', '/iserver/marketdata/snapshot', { query: { conids: faltan.join(','), fields: campos } });
            for (const fila of Array.isArray(data) ? data : []) {
                const tieneDatos = [CAMPO.ultimo, CAMPO.bid, CAMPO.ask].some((c) => fila[c] !== undefined);
                if (tieneDatos) salida[String(fila.conid)] = fila;
            }
            faltan = faltan.filter((c) => !salida[c]);
        }
    }
    return salida;
};

// Snapshot de IBKR → forma de Alpaca
// IV / 100: IBKR la da en porcentaje (28.5) y Alpaca en decimal (0.285).
const aSnapshotAlpaca = (fila = {}) => {
    const bp = num(fila[CAMPO.bid]);
    const ap = num(fila[CAMPO.ask]);
    const p = num(fila[CAMPO.ultimo]);
    const greeks = { delta: num(fila[CAMPO.delta]), gamma: num(fila[CAMPO.gamma]), theta: num(fila[CAMPO.theta]), vega: num(fila[CAMPO.vega]) };
    // SIN VERIFICAR el formato exacto: la doc dice que la IV (7633) viene "en porcentaje" → 28.5 o "28.5%" = 0.285
    const ivPct = num(fila[CAMPO.iv]);
    const snap = { latestQuote: { bp: bp ?? 0, ap: ap ?? 0 } };
    if (p !== null) snap.latestTrade = { p };
    if (Object.values(greeks).some((g) => g !== null)) snap.greeks = greeks;
    if (ivPct !== null) snap.impliedVolatility = ivPct / 100;
    return snap;
};

// ---------- Interfaz (misma que alpaca.adapter.js) ----------

// Cuenta → { buying_power, options_buying_power, cash, equity }. El summary trae cada campo como { amount, ... }.
export const obtenerCuenta = async () => {
    const id = cuenta();
    const s = await pedir('GET', `/portfolio/${encodeURIComponent(id)}/summary`);
    const valor = (campo) => num(s?.[campo]?.amount ?? s?.[`${campo}-s`]?.amount);
    return {
        id,
        account_number: id,
        status: null, // IBKR no da un estado equivalente al de Alpaca en el summary
        broker: 'ibkr',
        paper: esPaper(id),
        currency: s?.netliquidation?.currency ?? 'USD',
        buying_power: String(valor('buyingpower') ?? 0),
        // IBKR no separa un "poder de compra para opciones": se usa availablefunds (lo que queda para nuevas posiciones)
        options_buying_power: String(valor('availablefunds') ?? 0),
        cash: String(valor('totalcashvalue') ?? 0),
        equity: String(valor('netliquidation') ?? 0),
        portfolio_value: String(valor('netliquidation') ?? 0),
    };
};

// Posiciones → [{ symbol (OCC si es opción), asset_class, qty, side, avg_entry_price, current_price, market_value, unrealized_pl }]
export const obtenerPosiciones = async () => {
    const id = cuenta();
    const salida = [];
    for (let pagina = 0; pagina < 20; pagina++) {
        const lote = await pedir('GET', `/portfolio/${encodeURIComponent(id)}/positions/${pagina}`);
        const filas = Array.isArray(lote) ? lote : [];
        for (const p of filas) {
            const cantidad = num(p.position) ?? 0;
            if (cantidad === 0) continue;
            const esOpcion = String(p.assetClass).toUpperCase() === 'OPT';
            let symbol = String(p.ticker ?? p.contractDesc ?? '').toUpperCase();
            if (esOpcion) {
                // SIN VERIFICAR el formato de expiry (se aceptan YYYYMMDD o YYYY-MM-DD)
                try {
                    symbol = construirOCC({
                        ticker: p.ticker,
                        fecha_vencimiento: `${fechaDe(p.expiry)}T00:00:00Z`,
                        tipo: String(p.putOrCall).toUpperCase().startsWith('C') ? 'CALL' : 'PUT',
                        strike: num(p.strike),
                    });
                } catch { symbol = String(p.contractDesc ?? symbol); }
            }
            salida.push({
                symbol,
                conid: String(p.conid),
                asset_class: esOpcion ? 'us_option' : 'us_equity',
                qty: String(cantidad),
                side: cantidad < 0 ? 'short' : 'long',
                avg_entry_price: String(num(p.avgPrice) ?? num(p.avgCost) ?? 0),
                current_price: String(num(p.mktPrice) ?? 0),
                market_value: String(num(p.mktValue) ?? 0),
                unrealized_pl: String(num(p.unrealizedPnl) ?? 0),
            });
        }
        if (filas.length === 0 || filas.length < 100) break;
    }
    return salida;
};

// Status de IBKR → status de Alpaca (lo que revisan los servicios: filled, canceled, expired, rejected)
// Verificados: Filled, Submitted, PreSubmitted. SIN VERIFICAR (nombres comunes de IBKR): Cancelled, Inactive,
// PendingSubmit, PendingCancel, ApiCancelled.
export const estadoAlpaca = (status, lleno = 0) => {
    const s = String(status ?? '').toLowerCase().replace(/[\s_]/g, '');
    if (s === 'filled') return 'filled';
    if (['cancelled', 'canceled', 'apicancelled'].includes(s)) return 'canceled';
    if (s === 'inactive' || s === 'rejected') return 'rejected';
    if (s === 'pendingcancel') return 'pending_cancel';
    if (Number(lleno) > 0) return 'partially_filled';
    if (s === 'pendingsubmit' || s === 'presubmitted') return 'pending_new';
    if (s === 'submitted') return 'new';
    return s || 'new';
};

const aOrdenAlpaca = (o = {}) => {
    const lleno = num(o.filledQuantity ?? o.cum_fill ?? o.filled_quantity) ?? 0;
    const precio = num(o.avgPrice ?? o.average_price);
    return {
        id: String(o.orderId ?? o.order_id ?? o.id ?? ''),
        client_order_id: o.order_ref ?? o.cOID ?? null,
        symbol: o.ticker ?? o.symbol ?? null,
        side: o.side ? String(o.side).toLowerCase().startsWith('b') ? 'buy' : 'sell' : null,
        type: String(o.orderType ?? o.order_type ?? '').toLowerCase().includes('market') || o.orderType === 'MKT' ? 'market' : 'limit',
        qty: String(num(o.totalSize ?? o.size ?? o.quantity) ?? (lleno + (num(o.remainingQuantity) ?? 0))),
        filled_qty: String(lleno),
        filled_avg_price: precio !== null && lleno > 0 ? String(precio) : null,
        limit_price: o.price != null ? String(o.price) : null,
        status: estadoAlpaca(o.status ?? o.order_status, lleno),
        estado_ibkr: o.status ?? o.order_status ?? null,
    };
};

// Órdenes de la sesión del gateway (IBKR solo da las del día/sesión). status: open | closed | all (como Alpaca)
export const listarOrdenes = async ({ status = 'open', limit } = {}) => {
    cuenta();
    const data = await pedir('GET', '/iserver/account/orders', { query: { force: 'true' } });
    const cerradas = ['filled', 'canceled', 'rejected', 'expired'];
    let ordenes = (data?.orders ?? []).map(aOrdenAlpaca);
    if (status === 'open') ordenes = ordenes.filter((o) => !cerradas.includes(o.status));
    if (status === 'closed') ordenes = ordenes.filter((o) => cerradas.includes(o.status));
    return limit ? ordenes.slice(0, Number(limit)) : ordenes;
};

export const consultarOrden = async (id) => {
    cuenta();
    try {
        const o = await pedir('GET', `/iserver/account/order/status/${encodeURIComponent(id)}`);
        return aOrdenAlpaca({ orderId: id, ...o });
    } catch (error) {
        // El endpoint de status solo conoce las órdenes de la sesión actual; se busca también en la lista
        const enLista = (await listarOrdenes({ status: 'all' }).catch(() => [])).find((o) => o.id === String(id));
        if (enLista) return enLista;
        throw error;
    }
};

// Orden por el client_order_id que le pusimos (en IBKR va en cOID y regresa como order_ref)
export const consultarOrdenPorClienteId = async (clientOrderId) => {
    const o = (await listarOrdenes({ status: 'all' })).find((x) => x.client_order_id === String(clientOrderId));
    if (!o) throw boom.notFound(`IBKR no tiene una orden con client_order_id ${clientOrderId} en esta sesión.`);
    return o;
};

// Orden de Alpaca → orden de IBKR. Una pata: conid. Varias (mleg): combo con conidex; ratio negativo = venta.
// SIN VERIFICAR: que IBKR use el mismo signo que Alpaca en combos (precio positivo = débito, negativo = crédito).
export const traducirOrden = async (orden) => {
    const tipo = String(orden.type ?? 'limit').toLowerCase() === 'market' ? 'MKT' : 'LMT';
    const comun = {
        orderType: tipo,
        quantity: Number(orden.qty ?? 1),
        tif: String(orden.time_in_force ?? 'day').toUpperCase(),
        ...(tipo === 'LMT' ? { price: Number(orden.limit_price) } : {}),
        ...(orden.client_order_id ? { cOID: String(orden.client_order_id) } : {}),
    };
    if (tipo === 'LMT' && !Number.isFinite(comun.price)) throw boom.badRequest('IBKR: la orden límite necesita limit_price.');
    if (!(comun.quantity > 0)) throw boom.badRequest('IBKR: qty debe ser mayor que 0.');

    if (String(orden.order_class).toLowerCase() === 'mleg') {
        const patas = [];
        for (const l of orden.legs ?? []) {
            const ratio = Number(l.ratio_qty ?? 1) * (String(l.side).toLowerCase() === 'sell' ? -1 : 1);
            patas.push(`${await conidDe(l.symbol)}/${ratio}`);
        }
        if (patas.length < 2) throw boom.badRequest('IBKR: una orden mleg necesita al menos dos patas.');
        return { ...comun, conidex: `${CONID_SPREAD_USD};;;${patas.join(',')}`, side: 'BUY' };
    }
    return { ...comun, conid: Number(await conidDe(orden.symbol)), side: String(orden.side).toLowerCase() === 'sell' ? 'SELL' : 'BUY' };
};

// Manda la orden. IBKR a veces contesta con preguntas ("¿seguro?"): se confirman solas (solo cuenta paper) y se
// regresan en "avisos" para que quede registro.
export const enviarOrden = async (orden) => {
    const id = cuenta();
    if (!esPaper(id) && !(config.IBKR_PERMITIR_REAL === true || config.IBKR_PERMITIR_REAL === 'true')) {
        throw boom.forbidden(`IBKR: la cuenta ${id} no es paper (las paper empiezan con DU). Por seguridad esta API no manda órdenes a cuentas reales.`);
    }
    const cuerpo = await traducirOrden(orden);
    let r = await pedir('POST', `/iserver/account/${encodeURIComponent(id)}/orders`, { body: { orders: [cuerpo] } });
    const avisos = [];
    for (let i = 0; i < 5; i++) {
        const primera = Array.isArray(r) ? r[0] : r;
        if (primera?.order_id) {
            return {
                id: String(primera.order_id),
                client_order_id: cuerpo.cOID ?? null,
                symbol: orden.symbol ?? null,
                qty: String(cuerpo.quantity),
                status: estadoAlpaca(primera.order_status),
                estado_ibkr: primera.order_status ?? null,
                ...(avisos.length ? { avisos } : {}),
            };
        }
        if (primera?.id && primera?.message) {
            avisos.push(...[].concat(primera.message));
            r = await pedir('POST', `/iserver/reply/${encodeURIComponent(primera.id)}`, { body: { confirmed: true } });
            continue;
        }
        break;
    }
    throw boom.badGateway(`IBKR: respuesta inesperada al mandar la orden${avisos.length ? ` (avisos: ${avisos.join(' | ')})` : ''}.`);
};

export const cancelarOrden = async (id) => {
    const acct = cuenta();
    await pedir('DELETE', `/iserver/account/${encodeURIComponent(acct)}/order/${encodeURIComponent(id)}`);
    return { id, cancelada: true };
};

// Asignaciones y expiraciones: la Web API de IBKR no tiene un equivalente directo a las actividades OPASN/OPEXP de
// Alpaca. Se responde 501 en vez de [] para no hacer creer que "no hubo eventos".
export const obtenerActividades = async () => {
    cuenta();
    throw boom.notImplemented('IBKR: las asignaciones/expiraciones automáticas solo están con Alpaca. Revisa tus posiciones en IBKR y usa /avanzar a mano.');
};

// Cadena con la forma de Alpaca: { snapshots: { OCC: { latestQuote: { bp, ap }, latestTrade, greeks, impliedVolatility } } }
// IBKR pide un contrato a la vez, así que se limita a IBKR_MAX_STRIKES strikes por mes (los más cercanos al spot) y a
// 2 meses si no se da vencimiento.
export const obtenerCadena = async (ticker, { vencimiento, vencimiento_desde, vencimiento_hasta, tipo, strike_gte, strike_lte } = {}) => {
    cuenta();
    const t = String(ticker ?? '').toUpperCase().trim();
    if (!t) throw boom.badRequest('ticker es obligatorio.');
    const { conid, meses } = await accion(t);

    const desde = vencimiento ?? vencimiento_desde ?? null;
    const hasta = vencimiento ?? vencimiento_hasta ?? null;
    let mesesBuscados = meses;
    if (desde || hasta) {
        const pedidos = new Set();
        const ini = new Date(`${desde ?? new Date().toISOString().slice(0, 10)}T00:00:00Z`);
        const fin = new Date(`${hasta ?? desde}T00:00:00Z`);
        for (let d = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth(), 1)); d <= fin; d.setUTCMonth(d.getUTCMonth() + 1)) {
            pedidos.add(mesIbkr(d.toISOString()));
        }
        mesesBuscados = meses.filter((m) => pedidos.has(m));
    } else {
        mesesBuscados = meses.slice(0, 2);
    }
    const rights = !tipo ? ['C', 'P'] : [String(tipo).toUpperCase().startsWith('C') ? 'C' : 'P'];
    const maxStrikes = Number(config.IBKR_MAX_STRIKES) > 0 ? Number(config.IBKR_MAX_STRIKES) : 12;

    let spot = null;
    const contratos = [];
    for (const mes of mesesBuscados) {
        const strikes = await pedir('GET', '/iserver/secdef/strikes', { query: { conid, sectype: 'OPT', month: mes, exchange: 'SMART' } });
        for (const right of rights) {
            let lista = (right === 'C' ? strikes?.call : strikes?.put) ?? [];
            lista = lista.map(Number).filter((k) => Number.isFinite(k)
                && (strike_gte == null || k >= Number(strike_gte)) && (strike_lte == null || k <= Number(strike_lte)));
            if (lista.length > maxStrikes) {
                if (spot === null) spot = num(((await snapshot([conid], CAMPO.ultimo))[conid] ?? {})[CAMPO.ultimo]) ?? lista[Math.floor(lista.length / 2)];
                lista = [...lista].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot)).slice(0, maxStrikes);
            }
            for (const k of lista) {
                for (const c of await contratosDe(conid, mes, k, right)) {
                    if ((desde && c.vencimiento < desde) || (hasta && c.vencimiento > hasta)) continue;
                    contratos.push(c);
                }
            }
        }
    }

    const datos = await snapshot(contratos.map((c) => c.conid), CAMPOS_OPCION);
    const snapshots = {};
    for (const c of contratos) {
        const occ = construirOCC({ ticker: t, fecha_vencimiento: `${c.vencimiento}T00:00:00Z`, tipo: c.right === 'C' ? 'CALL' : 'PUT', strike: c.strike });
        cacheOpcion.set(occ, c.conid);
        snapshots[occ] = aSnapshotAlpaca(datos[c.conid]);
    }
    return { snapshots };
};

// Precio de una o varias acciones: { AAPL: 172.45 }. Último precio; si no hay, el mid.
export const obtenerSpot = async (tickers) => {
    cuenta();
    const lista = (Array.isArray(tickers) ? tickers : [tickers]).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (!lista.length) return {};
    const conids = {};
    for (const t of lista) conids[t] = (await accion(t)).conid;
    const datos = await snapshot(Object.values(conids), [CAMPO.ultimo, CAMPO.bid, CAMPO.ask].join(','));
    const out = {};
    for (const [t, c] of Object.entries(conids)) {
        const f = datos[c] ?? {};
        const ultimo = num(f[CAMPO.ultimo]);
        const bid = num(f[CAMPO.bid]);
        const ask = num(f[CAMPO.ask]);
        out[t] = ultimo ?? (bid !== null && ask !== null ? (bid + ask) / 2 : null);
    }
    return out;
};

// Barras diarias: { AAPL: [{ t, o, h, l, c, v }] } (igual que Alpaca). Solo timeframe 1Day.
export const obtenerBars = async ({ symbols, limit = 25, dias = 40 } = {}) => {
    cuenta();
    const lista = (Array.isArray(symbols) ? symbols : [symbols]).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    const salida = {};
    for (const t of lista) {
        try {
            const { conid } = await accion(t);
            const data = await pedir('GET', '/iserver/marketdata/history', { query: { conid, period: `${Math.max(Number(dias) || 40, 1)}d`, bar: '1d' } });
            salida[t] = (data?.data ?? []).map((b) => ({
                t: new Date(Number(b.t)).toISOString(), o: num(b.o), h: num(b.h), l: num(b.l), c: num(b.c), v: num(b.v),
            })).slice(-Math.max(Number(limit) || 0, 1));
        } catch (error) {
            console.warn(`IBKR obtenerBars: se omite ${t}: ${error.message}`);
        }
    }
    return salida;
};

// La Web API de IBKR no tiene un endpoint de noticias que se haya podido verificar
export const obtenerNoticias = async () => {
    cuenta();
    throw boom.notImplemented('IBKR: las noticias solo están con Alpaca. Usa x-broker: alpaca en /noticias.');
};
