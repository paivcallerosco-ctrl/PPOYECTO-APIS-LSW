// Pruebas del adaptador de Interactive Brokers (ibkr.adapter.js) contra un Client Portal Gateway SIMULADO:
// un servidor HTTP local que responde como la Web API de IBKR (formas tomadas de la referencia oficial).
// No toca IBKR real ni MongoDB. Correr con: npm run test:unit
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import config from '../src/config/config.js';
import * as ibkr from '../src/api/v2/services/brokers/ibkr.adapter.js';
import { enviarSinDuplicar } from '../src/api/v2/services/ordenSegura.service.js';

const CUENTA = 'DU1234567';
const AAPL = 265598;
// conid de cada opción simulada: 9 + strike + C/P + día
const conidOpcion = (k, right, fecha) => Number(`9${k}${right === 'C' ? 1 : 2}${fecha.slice(-2)}`);

let servidor;
let puerto;
let gw; // estado del gateway simulado

const nuevoGateway = () => ({
    sinSesion: false,
    peticiones: [],
    visto: new Set(), // conids que ya pasaron el pre-flight
    ordenes: [],
    preguntas: 1, // cuántas preguntas "¿seguro?" contesta IBKR antes de aceptar la orden
});

const responder = (res, status, json) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
};

const manejar = (req, res, cuerpo) => {
    const url = new URL(req.url, 'http://x');
    const q = Object.fromEntries(url.searchParams);
    const ruta = url.pathname.replace('/v1/api', '');
    gw.peticiones.push({ metodo: req.method, ruta, q, cuerpo });
    if (gw.sinSesion) return responder(res, 401, { error: 'not authenticated' });

    if (ruta === '/iserver/secdef/search') {
        return responder(res, 200, [{ conid: AAPL, symbol: 'AAPL', companyName: 'APPLE INC', sections: [{ secType: 'STK' }, { secType: 'OPT', months: 'DEC26;JAN27', exchange: 'SMART' }] }]);
    }
    if (ruta === '/iserver/secdef/strikes') {
        return responder(res, 200, { call: [150, 160, 170, 180, 190], put: [150, 160, 170, 180, 190] });
    }
    if (ruta === '/iserver/secdef/info') {
        // Strike que no existe → lista vacía. Diciembre trae dos vencimientos (semanal del 11 y mensual del 18)
        if (![150, 160, 170, 180, 190].includes(Number(q.strike))) return responder(res, 200, []);
        const fechas = q.month === 'DEC26' ? ['20261211', '20261218'] : ['20270115'];
        return responder(res, 200, fechas.map((f) => ({ conid: conidOpcion(q.strike, q.right, f), symbol: 'AAPL', right: q.right, strike: Number(q.strike), maturityDate: f, multiplier: '100' })));
    }
    if (ruta === '/iserver/marketdata/snapshot') {
        const filas = q.conids.split(',').map((c) => {
            if (!gw.visto.has(c)) { gw.visto.add(c); return { conid: Number(c), conidEx: c }; } // pre-flight: sin datos
            if (Number(c) === AAPL) return { conid: AAPL, 31: 'C172.45', 84: '172.40', 86: '172.50' };
            return { conid: Number(c), 31: '5.00', 84: '4.90', 86: '5.10', 7308: '-0.220', 7309: '0.010', 7310: '-0.050', 7311: '0.200', 7633: '28.5%' };
        });
        return responder(res, 200, filas);
    }
    if (ruta === `/portfolio/${CUENTA}/summary`) {
        return responder(res, 200, {
            buyingpower: { amount: 200000, currency: 'USD', isNull: false },
            availablefunds: { amount: 50000, currency: 'USD', isNull: false },
            totalcashvalue: { amount: 48000, currency: 'USD', isNull: false },
            netliquidation: { amount: 61000, currency: 'USD', isNull: false },
        });
    }
    if (ruta === `/portfolio/${CUENTA}/positions/0`) {
        return responder(res, 200, [
            { acctId: CUENTA, conid: AAPL, ticker: 'AAPL', assetClass: 'STK', position: 100, avgPrice: 150, mktPrice: 172, mktValue: 17200, unrealizedPnl: 2200 },
            { acctId: CUENTA, conid: 555, ticker: 'AAPL', assetClass: 'OPT', position: -1, expiry: '20261218', putOrCall: 'P', strike: '160', avgPrice: 5, mktPrice: 4, mktValue: -400 },
            { acctId: CUENTA, conid: 556, ticker: 'MSFT', assetClass: 'STK', position: 0 },
        ]);
    }
    if (ruta === `/iserver/account/${CUENTA}/orders` && req.method === 'POST') {
        const orden = cuerpo.orders[0];
        if (gw.preguntas > 0) {
            gw.preguntas--;
            gw.pendiente = orden;
            return responder(res, 200, [{ id: 'pregunta-1', message: ['You are about to submit a price that exceeds...'], isSuppressed: false, messageIds: ['o163'] }]);
        }
        gw.ordenes.push(orden);
        return responder(res, 200, [{ order_id: '987', order_status: 'PreSubmitted', encrypt_message: '1' }]);
    }
    if (ruta.startsWith('/iserver/reply/')) {
        gw.ordenes.push(gw.pendiente);
        return responder(res, 200, [{ order_id: '987', order_status: 'PreSubmitted', encrypt_message: '1' }]);
    }
    if (ruta === '/iserver/account/orders') {
        return responder(res, 200, {
            orders: [
                { orderId: 987, status: 'Filled', filledQuantity: 1, remainingQuantity: 0, totalSize: 1, avgPrice: '4.95', price: 5, ticker: 'AAPL', side: 'SELL', orderType: 'Limit', order_ref: 'wheel-abc-abrir' },
                { orderId: 988, status: 'Cancelled', filledQuantity: 0, remainingQuantity: 1, totalSize: 1, ticker: 'AAPL', side: 'BUY', orderType: 'Limit', order_ref: 'pmcc-x-abrir' },
                { orderId: 989, status: 'Submitted', filledQuantity: 0, remainingQuantity: 2, totalSize: 2, ticker: 'MSFT', side: 'BUY', orderType: 'Limit', order_ref: 'ratio-y-abrir-1' },
            ],
            snapshot: true,
        });
    }
    if (ruta.startsWith('/iserver/account/order/status/')) {
        const id = ruta.split('/').pop();
        if (id === '987') return responder(res, 200, { order_status: 'Filled', cum_fill: '1', average_price: '4.95', side: 'S', order_type: 'Limit' });
        return responder(res, 503, { error: 'order not found in this session' });
    }
    if (ruta.startsWith(`/iserver/account/${CUENTA}/order/`) && req.method === 'DELETE') {
        return responder(res, 200, { msg: 'Request was submitted', order_id: Number(ruta.split('/').pop()), conid: -1 });
    }
    if (ruta === '/iserver/marketdata/history') {
        return responder(res, 200, { symbol: 'AAPL', data: [
            { o: 170, c: 171, h: 172, l: 169, v: 1000, t: 1798675200000 },
            { o: 171, c: 173, h: 174, l: 170, v: 1200, t: 1798761600000 },
        ] });
    }
    return responder(res, 404, { error: `ruta simulada no existe: ${req.method} ${ruta}` });
};

before(async () => {
    servidor = http.createServer((req, res) => {
        let t = '';
        req.on('data', (c) => { t += c; });
        req.on('end', () => manejar(req, res, t ? JSON.parse(t) : undefined));
    });
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
    puerto = servidor.address().port;
});
after(() => servidor.close());

beforeEach(() => {
    gw = nuevoGateway();
    ibkr.limpiarCache();
    config.IBKR_GATEWAY_URL = `http://127.0.0.1:${puerto}/v1/api`;
    config.IBKR_ACCOUNT_ID = CUENTA;
    config.IBKR_PETICIONES_POR_SEG = 1000;
    config.IBKR_SNAPSHOT_ESPERA_MS = 0;
    config.IBKR_MAX_STRIKES = 12;
    config.IBKR_VERIFICAR_TLS = false;
    config.IBKR_PERMITIR_REAL = false;
});

// ---------- Configuración y conexión ----------

test('sin IBKR_ACCOUNT_ID: las 12 funciones responden 503 "IBKR no está configurado" y no llaman al gateway', async () => {
    config.IBKR_ACCOUNT_ID = '';
    const funciones = ['obtenerCuenta', 'obtenerPosiciones', 'listarOrdenes', 'consultarOrden', 'enviarOrden', 'consultarOrdenPorClienteId',
        'obtenerActividades', 'cancelarOrden', 'obtenerCadena', 'obtenerSpot', 'obtenerBars', 'obtenerNoticias'];
    for (const f of funciones) {
        await assert.rejects(ibkr[f]('AAPL'), (e) => e.output.statusCode === 503 && /IBKR no está configurado/.test(e.message), f);
    }
    assert.equal(gw.peticiones.length, 0);
});

test('gateway apagado → 503 que dice cómo arrancarlo; sin sesión iniciada (401) → 503 que pide iniciar sesión', async () => {
    config.IBKR_GATEWAY_URL = 'http://127.0.0.1:9/v1/api';
    await assert.rejects(ibkr.obtenerCuenta(), (e) => e.output.statusCode === 503 && /no está corriendo/.test(e.message));
    config.IBKR_GATEWAY_URL = `http://127.0.0.1:${puerto}/v1/api`;
    gw.sinSesion = true;
    await assert.rejects(ibkr.obtenerCuenta(), (e) => e.output.statusCode === 503 && /inicia sesión/.test(e.message));
});

test('certificado autofirmado: solo se acepta si el gateway está en localhost; otro host → 503 sin conectarse', async () => {
    config.IBKR_GATEWAY_URL = 'https://gateway.ejemplo.com/v1/api';
    await assert.rejects(ibkr.obtenerCuenta(), (e) => e.output.statusCode === 503 && /localhost/.test(e.message));
    assert.equal(gw.peticiones.length, 0);
});

// ---------- Cuenta y posiciones ----------

test('obtenerCuenta: summary de IBKR → buying_power y options_buying_power (availablefunds) como Alpaca', async () => {
    const c = await ibkr.obtenerCuenta();
    assert.equal(c.buying_power, '200000');
    assert.equal(c.options_buying_power, '50000');
    assert.equal(c.cash, '48000');
    assert.equal(c.paper, true);
});

test('obtenerPosiciones: acción como us_equity y opción con símbolo OCC; posición vendida en negativo con side short', async () => {
    const p = await ibkr.obtenerPosiciones();
    assert.equal(p.length, 2, 'la posición en 0 se omite');
    assert.deepEqual([p[0].symbol, p[0].asset_class, p[0].qty, p[0].side], ['AAPL', 'us_equity', '100', 'long']);
    assert.deepEqual([p[1].symbol, p[1].asset_class, p[1].qty, p[1].side], ['AAPL261218P00160000', 'us_option', '-1', 'short']);
});

// ---------- Market data ----------

test('obtenerCadena: put 160 del 18-dic → OCC con bid/ask, greeks e IV en decimal; repite el snapshot por el pre-flight', async () => {
    const { snapshots } = await ibkr.obtenerCadena('aapl', { vencimiento: '2026-12-18', tipo: 'put', strike_gte: 160, strike_lte: 160 });
    assert.deepEqual(Object.keys(snapshots), ['AAPL261218P00160000'], 'la semanal del 11 queda fuera');
    const s = snapshots.AAPL261218P00160000;
    assert.deepEqual(s.latestQuote, { bp: 4.9, ap: 5.1 });
    assert.equal(s.latestTrade.p, 5);
    assert.equal(s.greeks.delta, -0.22);
    assert.equal(s.impliedVolatility, 0.285);
    const snaps = gw.peticiones.filter((x) => x.ruta === '/iserver/marketdata/snapshot');
    assert.equal(snaps.length, 2, 'primera = pre-flight sin datos, segunda = datos');
});

test('obtenerCadena sin filtro de strike: máximo IBKR_MAX_STRIKES por mes, los más cercanos al spot (172.45)', async () => {
    config.IBKR_MAX_STRIKES = 2;
    const { snapshots } = await ibkr.obtenerCadena('AAPL', { vencimiento: '2026-12-18', tipo: 'call' });
    assert.deepEqual(Object.keys(snapshots).sort(), ['AAPL261218C00170000', 'AAPL261218C00180000']);
});

test('obtenerSpot: quita el prefijo "C" del último precio (C172.45 → 172.45)', async () => {
    assert.deepEqual(await ibkr.obtenerSpot(['aapl']), { AAPL: 172.45 });
});

test('obtenerBars: history de IBKR → { AAPL: [{ t, o, h, l, c, v }] } como Alpaca', async () => {
    const b = await ibkr.obtenerBars({ symbols: ['AAPL'], limit: 1, dias: 30 });
    assert.equal(b.AAPL.length, 1);
    assert.equal(b.AAPL[0].c, 173);
    assert.match(b.AAPL[0].t, /^\d{4}-\d{2}-\d{2}T/);
    const h = gw.peticiones.find((x) => x.ruta === '/iserver/marketdata/history');
    assert.deepEqual([h.q.period, h.q.bar], ['30d', '1d']);
});

// ---------- Órdenes ----------

test('enviarOrden (venta de put del Wheel): traduce OCC → conid, LMT, DAY, cOID; confirma la pregunta de IBKR y la regresa en avisos', async () => {
    const r = await ibkr.enviarOrden({
        symbol: 'AAPL261218P00160000', qty: '1', side: 'sell', type: 'limit', limit_price: '5.00', time_in_force: 'day', client_order_id: 'wheel-abc-abrir',
    });
    assert.equal(gw.ordenes.length, 1);
    assert.deepEqual(gw.ordenes[0], { orderType: 'LMT', quantity: 1, tif: 'DAY', price: 5, cOID: 'wheel-abc-abrir', conid: conidOpcion(160, 'P', '20261218'), side: 'SELL' });
    assert.ok(gw.peticiones.some((x) => x.ruta === '/iserver/reply/pregunta-1' && x.cuerpo.confirmed === true));
    assert.equal(r.id, '987');
    assert.equal(r.status, 'pending_new');
    assert.equal(r.avisos.length, 1);
});

test('enviarOrden mleg (rolar del Wheel): combo conidex con la venta en negativo y el precio tal cual (crédito negativo)', async () => {
    gw.preguntas = 0;
    await ibkr.enviarOrden({
        order_class: 'mleg', qty: '2', type: 'limit', limit_price: '-0.50', time_in_force: 'day', client_order_id: 'wheel-abc-rolar-1',
        legs: [
            { symbol: 'AAPL261218P00160000', ratio_qty: '1', side: 'buy', position_intent: 'buy_to_close' },
            { symbol: 'AAPL270115P00150000', ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
        ],
    });
    const o = gw.ordenes[0];
    assert.equal(o.conidex, `28812380;;;${conidOpcion(160, 'P', '20261218')}/1,${conidOpcion(150, 'P', '20270115')}/-1`);
    assert.equal(o.price, -0.5);
    assert.equal(o.quantity, 2);
});

test('enviarOrden con cuenta que NO es paper (U...) → 403 y no manda nada', async () => {
    config.IBKR_ACCOUNT_ID = 'U7654321';
    await assert.rejects(ibkr.enviarOrden({ symbol: 'AAPL', qty: '1', side: 'buy', type: 'market' }), (e) => e.output.statusCode === 403);
    assert.equal(gw.peticiones.length, 0);
});

test('contrato inexistente en IBKR → 404 antes de mandar la orden', async () => {
    await assert.rejects(ibkr.enviarOrden({ symbol: 'AAPL261218P00165000', qty: '1', side: 'sell', type: 'limit', limit_price: '1' }),
        (e) => e.output.statusCode === 404);
    assert.equal(gw.ordenes.length, 0);
});

test('consultarOrden: Filled → filled con precio de ejecución; si el status no la encuentra, la busca en la lista', async () => {
    const o = await ibkr.consultarOrden('987');
    assert.deepEqual([o.status, o.filled_qty, o.filled_avg_price], ['filled', '1', '4.95']);
    const c = await ibkr.consultarOrden('988');
    assert.equal(c.status, 'canceled');
});

test('listarOrdenes open/closed y consultarOrdenPorClienteId (order_ref)', async () => {
    assert.deepEqual((await ibkr.listarOrdenes({ status: 'open' })).map((o) => o.id), ['989']);
    assert.deepEqual((await ibkr.listarOrdenes({ status: 'closed' })).map((o) => o.id), ['987', '988']);
    assert.equal((await ibkr.consultarOrdenPorClienteId('ratio-y-abrir-1')).id, '989');
    await assert.rejects(ibkr.consultarOrdenPorClienteId('no-existe'), (e) => e.output.statusCode === 404);
});

test('estadoAlpaca: traduce los status de IBKR a los que revisan los servicios', () => {
    assert.equal(ibkr.estadoAlpaca('Filled'), 'filled');
    assert.equal(ibkr.estadoAlpaca('Cancelled'), 'canceled');
    assert.equal(ibkr.estadoAlpaca('Inactive'), 'rejected');
    assert.equal(ibkr.estadoAlpaca('Submitted'), 'new');
    assert.equal(ibkr.estadoAlpaca('PreSubmitted'), 'pending_new');
    assert.equal(ibkr.estadoAlpaca('Submitted', 1), 'partially_filled');
});

test('cancelarOrden → DELETE /iserver/account/{cuenta}/order/{id}', async () => {
    assert.deepEqual(await ibkr.cancelarOrden('989'), { id: '989', cancelada: true });
    assert.ok(gw.peticiones.some((x) => x.metodo === 'DELETE' && x.ruta === `/iserver/account/${CUENTA}/order/989`));
});

test('noticias y asignaciones/expiraciones → 501 (no se inventa una lista vacía)', async () => {
    await assert.rejects(ibkr.obtenerNoticias({ symbols: ['AAPL'] }), (e) => e.output.statusCode === 501);
    await assert.rejects(ibkr.obtenerActividades({}), (e) => e.output.statusCode === 501);
});

test('ordenSegura con IBKR: si el cOID ya existía, recupera la orden en vez de mandar otra', async () => {
    const broker = {
        ...ibkr,
        enviarOrden: async () => { throw new Error('IBKR: client_order_id already exists'); },
    };
    const r = await enviarSinDuplicar(broker, { symbol: 'AAPL', client_order_id: 'wheel-abc-abrir' });
    assert.equal(r.id, '987');
});
