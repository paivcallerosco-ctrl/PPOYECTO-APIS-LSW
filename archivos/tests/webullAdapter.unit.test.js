// Pruebas del adaptador de Webull (webull.adapter.js):
//   1. La firma contra firmas generadas con el código del SDK OFICIAL de Webull (webull-openapi-python-sdk 3.0.4,
//      default_signature_composer.calc_signature con hora y nonce fijos). Si una sola letra del algoritmo está mal,
//      estas pruebas fallan.
//   2. Las funciones contra un servidor de Webull SIMULADO que además revisa la firma de cada petición.
// No toca Webull real. Correr con: npm run test:unit
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import config from '../src/config/config.js';
import * as webull from '../src/api/v1/services/brokers/webull.adapter.js';

// ---------- 1. Firma contra el SDK oficial ----------

const FIJO = { host: 'api.sandbox.webull.com', appKey: 'APPKEY123', appSecret: 'SECRETO456', ahora: new Date('2026-11-12T20:00:00Z'), nonce: 'nonce-fijo-123' };

test('firma GET con query = la del SDK oficial de Webull', () => {
    const h = webull.firmar({ ...FIJO, ruta: '/trading/orders/get', query: { account_id: 'ACC1', client_order_id: 'wheel-abc-abrir' } });
    assert.equal(h['x-signature'], 'wfc2HL8ViVtbRvmMDvHoNgDevIjHtdiQD9D7Y2ii6Ps=');
    assert.equal(h['x-timestamp'], '2026-11-12T20:00:00Z');
    assert.equal(h['x-signature-algorithm'], 'HMAC-SHA256');
});

test('firma POST con cuerpo (orden de opción) = la del SDK oficial de Webull', () => {
    const cuerpo = JSON.stringify({ account_id: 'ACC1', new_orders: [{ client_order_id: 'x1', combo_type: 'NORMAL', order_type: 'LIMIT', quantity: '1', limit_price: '5.00', option_strategy: 'SINGLE', side: 'SELL', time_in_force: 'DAY', entrust_type: 'QTY', legs: [{ side: 'SELL', quantity: '1', symbol: 'AAPL', strike_price: '160', option_expire_date: '2026-12-18', instrument_type: 'OPTION', option_type: 'PUT', market: 'US' }] }] });
    const h = webull.firmar({ ...FIJO, ruta: '/trading/orders/place', cuerpo });
    assert.equal(h['x-signature'], 'qwUEf3TMdyAuNNAp4/hp7DsX7mvjVLEO2WpEVzLZFSk=');
});

test('firma con comas en la query (símbolos OCC) = la del SDK oficial de Webull', () => {
    const h = webull.firmar({ ...FIJO, ruta: '/market-data/options/snapshots/list', query: { symbols: 'AAPL261218P00160000,AAPL261218C00170000', category: 'US_OPTION' } });
    assert.equal(h['x-signature'], 'eDZ2Ffz4/xNVd/nVQvRogF4e1NC2HYwIKrx/35D1P3c=');
});

// ---------- 2. Servidor de Webull simulado ----------

let servidor;
let puerto;
let wb;

const nuevo = () => ({ peticiones: [], tokenPedido: false, tokenAprobado: false, ordenes: [], firmasMalas: 0 });

const responder = (res, status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };

const manejar = (req, res, crudo) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const query = Object.fromEntries(url.searchParams);
    const ruta = url.pathname;
    // Revisa la firma igual que lo haría Webull: con los mismos datos debe salir la misma
    const esperada = webull.firmar({
        host: req.headers.host, ruta, query, cuerpo: crudo || null, appKey: req.headers['x-app-key'], appSecret: 'secreto-prueba',
        ahora: new Date(req.headers['x-timestamp']), nonce: req.headers['x-signature-nonce'],
    })['x-signature'];
    if (esperada !== req.headers['x-signature']) { wb.firmasMalas++; return responder(res, 401, { message: 'signature mismatch' }); }
    const body = crudo ? JSON.parse(crudo) : undefined;
    wb.peticiones.push({ metodo: req.method, ruta, query, body, headers: req.headers });

    if (ruta === '/openapi/config') return responder(res, 200, { token_check_enabled: wb.tokenPedido });
    if (ruta === '/auth/tokens/create') return responder(res, 200, { token: 'tok-1', expires: 9999999999999, status: 'PENDING' });
    if (ruta === '/auth/tokens/check') return responder(res, 200, { token: 'tok-1', expires: 9999999999999, status: wb.tokenAprobado ? 'NORMAL' : 'PENDING' });
    if (wb.tokenPedido && req.headers['x-access-token'] !== 'tok-1') return responder(res, 401, { message: 'token required' });

    if (ruta === '/trading/accounts/list') return responder(res, 200, [{ account_id: 'WB-PAPER-1', account_type: 'MARGIN' }]);
    if (ruta === '/trading/assets/balances/get') {
        return responder(res, 200, { total_asset: '61000', account_currency_assets: [{ currency: 'USD', buying_power: '200000', option_buying_power: '50000', cash_balance: '48000', net_liquidation_value: '61000' }] });
    }
    if (ruta === '/trading/assets/positions/list') {
        return responder(res, 200, [
            { symbol: 'AAPL', instrument_type: 'EQUITY', quantity: '100', cost_price: '150', last_price: '172' },
            { symbol: 'AAPL', instrument_type: 'OPTION', option_type: 'PUT', strike_price: '160', option_expire_date: '2026-12-18', quantity: '1', side: 'SHORT', cost_price: '5' },
        ]);
    }
    if (ruta === '/trading/orders/place') {
        wb.ordenes.push({ cuerpo: body, categoria: req.headers.category });
        return responder(res, 200, { client_order_id: body.new_orders[0].client_order_id, order_id: 'WB-777' });
    }
    if (ruta === '/trading/orders/get') {
        if (query.client_order_id === 'no-existe') return responder(res, 200, { orders: [] });
        return responder(res, 200, { orders: [{ client_order_id: query.client_order_id, order_id: 'WB-777', status: 'FILLED', filled_quantity: '1', filled_price: '4.95', quantity: '1', side: 'SELL', order_type: 'LIMIT', legs: [{ id: 'leg-1', symbol: 'AAPL' }] }] });
    }
    if (ruta === '/trading/orders/open-orders/list') {
        return responder(res, 200, { orders: [{ client_order_id: 'ratio-y-abrir-1', status: 'SUBMITTED', filled_quantity: '0', quantity: '2' }] });
    }
    if (ruta === '/trading/orders/historical-orders/list') {
        return responder(res, 200, { orders: [
            { client_order_id: 'wheel-abc-abrir', status: 'FILLED', filled_quantity: '1', filled_price: '4.95' },
            { client_order_id: 'pmcc-x-abrir', status: 'CANCELLED', filled_quantity: '0' },
            { client_order_id: 'ratio-y-abrir-1', status: 'SUBMITTED', filled_quantity: '0' },
        ] });
    }
    if (ruta === '/trading/orders/cancel') return responder(res, 200, { client_order_id: body.client_order_id });
    if (ruta === '/trading/instruments/options/contracts/list') {
        const todos = [150, 160, 170].flatMap((k) => ['PUT', 'CALL'].map((t) => ({ symbol: 'AAPL', strike_price: String(k), option_type: t, expire_date: '2026-12-18' })));
        return responder(res, 200, todos.filter((c) => (!query.option_type || c.option_type === query.option_type)
            && (!query.strike_price_gte || Number(c.strike_price) >= Number(query.strike_price_gte))
            && (!query.strike_price_lte || Number(c.strike_price) <= Number(query.strike_price_lte))));
    }
    if (ruta === '/market-data/options/snapshots/list') {
        return responder(res, 200, query.symbols.split(',').map((s) => ({ symbol: s, price: '5.00', bid: '4.90', ask: '5.10', volume: '321', open_interest: '1500', delta: '-0.22', imp_vol: '0.285' })));
    }
    if (ruta === '/market-data/stocks/snapshots/list') {
        return responder(res, 200, query.symbols.split(',').map((s) => ({ symbol: s, price: '172.45', bid: '172.40', ask: '172.50' })));
    }
    if (ruta === '/market-data/stocks/bars/list') {
        return responder(res, 200, body.symbols.map((s) => ({ symbol: s, result: [
            { time: '2026-11-11T00:00:00Z', open: '171', high: '174', low: '170', close: '173', volume: '1200' },
            { time: '2026-11-10T00:00:00Z', open: '170', high: '172', low: '169', close: '171', volume: '1000' },
        ] })));
    }
    if (ruta === '/market-data/news/stock-news/list') {
        if (query.symbol === 'SINNOTICIAS') return responder(res, 404, { status: 404, error: 'Not Found', message: 'No message available' });
        return responder(res, 200, { symbol: query.symbol, data: [
            { news_id: 'n1', title: 'Apple sube', summary: 'Resumen', source: 'Benzinga', url: 'https://ejemplo.com/n1', publish_time: new Date(Date.now() - 3600e3).toISOString(), sentiment: 'POSITIVE' },
            { news_id: 'n0', title: 'Vieja', publish_time: new Date(Date.now() - 30 * 24 * 3600e3).toISOString() },
        ] });
    }
    if (ruta === '/market-data/fundamentals/dividend-calendars/list') {
        return responder(res, 200, [
            { symbol: query.symbol, amount: '0.27', div_type: 'CASH_DIVIDEND', declare_date: '2026-07-31', ex_div_date: '2026-08-10', record_date: '2026-08-10', pay_date: '2026-08-13' },
            { symbol: query.symbol, amount: '0.27', div_type: 'CASH_DIVIDEND', ex_div_date: '2026-11-12', record_date: '2026-11-12', pay_date: '2026-11-16' },
            { symbol: query.symbol, amount: '1.00', div_type: 'STOCK_DIVIDEND', ex_div_date: '2026-11-20' },
        ]);
    }
    return responder(res, 404, { message: `ruta simulada no existe: ${req.method} ${ruta}` });
};

before(async () => {
    servidor = http.createServer((req, res) => {
        let t = '';
        req.on('data', (c) => { t += c; });
        req.on('end', () => manejar(req, res, t));
    });
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
    puerto = servidor.address().port;
});
after(() => servidor.close());

beforeEach(() => {
    wb = nuevo();
    webull.reiniciar();
    config.WEBULL_APP_KEY = 'llave-prueba';
    config.WEBULL_APP_SECRET = 'secreto-prueba';
    config.WEBULL_ACCOUNT_ID = '';
    // "sandbox" en el host (como api.sandbox.webull.com) para que cuente como paper
    config.WEBULL_API_URL = `http://sandbox.localhost:${puerto}`;
    config.WEBULL_DATA_URL = undefined;
    config.WEBULL_PERMITIR_REAL = false;
    config.WEBULL_PAUSA_MS = 0;
});

// fetch de Node no resuelve *.localhost en todos los sistemas: se redirige a 127.0.0.1 conservando el Host
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (url, opciones = {}) => {
    const u = new URL(url);
    if (u.hostname.endsWith('.localhost')) {
        return new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method: opciones.method, headers: { ...opciones.headers, host: u.host } }, (res) => {
                let t = '';
                res.on('data', (c) => { t += c; });
                res.on('end', () => resolve(new Response(t, { status: res.statusCode })));
            });
            req.on('error', reject);
            if (opciones.body) req.write(opciones.body);
            req.end();
        });
    }
    return fetchOriginal(url, opciones);
};

test('sin llaves: las 12 funciones responden 503 "Webull no está configurado" sin llamar a Webull', async () => {
    config.WEBULL_APP_KEY = '';
    for (const f of ['obtenerCuenta', 'obtenerPosiciones', 'listarOrdenes', 'consultarOrden', 'enviarOrden', 'consultarOrdenPorClienteId',
        'obtenerActividades', 'cancelarOrden', 'obtenerCadena', 'obtenerSpot', 'obtenerBars', 'obtenerNoticias']) {
        await assert.rejects(webull[f]('AAPL'), (e) => e.output.statusCode === 503 && /Webull no está configurado/.test(e.message), f);
    }
    assert.equal(wb.peticiones.length, 0);
});

test('obtenerCuenta: toma la primera cuenta de la lista y traduce el saldo a la forma de Alpaca (firma válida en cada petición)', async () => {
    const c = await webull.obtenerCuenta();
    assert.equal(c.id, 'WB-PAPER-1');
    assert.equal(c.buying_power, '200000');
    assert.equal(c.options_buying_power, '50000');
    assert.equal(c.cash, '48000');
    assert.equal(c.paper, true);
    assert.equal(wb.firmasMalas, 0);
    assert.equal(wb.peticiones.find((p) => p.ruta === '/trading/assets/balances/get').query.account_id, 'WB-PAPER-1');
});

test('token 2FA: si Webull lo pide → 503 "aprueba en la app"; ya aprobado → manda x-access-token', async () => {
    wb.tokenPedido = true;
    await assert.rejects(webull.obtenerCuenta(), (e) => e.output.statusCode === 503 && /aprueba/.test(e.message));
    wb.tokenAprobado = true;
    const c = await webull.obtenerCuenta();
    assert.equal(c.buying_power, '200000');
    assert.equal(wb.peticiones.at(-1).headers['x-access-token'], 'tok-1');
});

test('obtenerPosiciones: acción como us_equity y opción vendida como OCC con qty negativa', async () => {
    const p = await webull.obtenerPosiciones();
    assert.deepEqual([p[0].symbol, p[0].asset_class, p[0].qty, p[0].side], ['AAPL', 'us_equity', '100', 'long']);
    assert.deepEqual([p[1].symbol, p[1].asset_class, p[1].qty, p[1].side], ['AAPL261218P00160000', 'us_option', '-1', 'short']);
});

test('enviarOrden (venta de put del Wheel): formato del SDK oficial, categoría US_OPTION y id = client_order_id', async () => {
    const r = await webull.enviarOrden({
        symbol: 'AAPL261218P00160000', qty: '1', side: 'sell', type: 'limit', limit_price: '5.00', time_in_force: 'day', client_order_id: 'wheel-abc-abrir',
    });
    const { cuerpo, categoria } = wb.ordenes[0];
    assert.equal(categoria, 'US_OPTION');
    assert.equal(cuerpo.account_id, 'WB-PAPER-1');
    assert.deepEqual(cuerpo.new_orders[0], {
        client_order_id: 'wheel-abc-abrir', combo_type: 'NORMAL', order_type: 'LIMIT', quantity: '1', limit_price: '5.00', time_in_force: 'DAY', entrust_type: 'QTY',
        side: 'SELL', option_strategy: 'SINGLE',
        legs: [{ side: 'SELL', quantity: '1', symbol: 'AAPL', strike_price: '160', option_expire_date: '2026-12-18', instrument_type: 'OPTION', option_type: 'PUT', market: 'US' }],
    });
    assert.equal(r.id, 'wheel-abc-abrir');
    assert.equal(r.order_id_webull, 'WB-777');
});

test('enviarOrden mleg (rolar con crédito): CALENDAR, precio positivo y side SELL', async () => {
    await webull.enviarOrden({
        order_class: 'mleg', qty: '1', type: 'limit', limit_price: '-0.50', time_in_force: 'day', client_order_id: 'wheel-abc-rolar-1',
        legs: [
            { symbol: 'AAPL261218P00160000', ratio_qty: '1', side: 'buy', position_intent: 'buy_to_close' },
            { symbol: 'AAPL270115P00160000', ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
        ],
    });
    const o = wb.ordenes[0].cuerpo.new_orders[0];
    assert.equal(o.option_strategy, 'CALENDAR');
    assert.equal(o.limit_price, '0.50');
    assert.equal(o.side, 'SELL');
    assert.deepEqual(o.legs.map((l) => [l.side, l.option_expire_date]), [['BUY', '2026-12-18'], ['SELL', '2027-01-15']]);
});

test('enviarOrden con el host real (no sandbox) → 403 sin mandar nada', async () => {
    config.WEBULL_API_URL = `http://127.0.0.1:${puerto}`;
    await assert.rejects(webull.enviarOrden({ symbol: 'AAPL', qty: '1', side: 'buy', type: 'market' }), (e) => e.output.statusCode === 403);
    assert.equal(wb.peticiones.length, 0);
});

test('consultarOrden: FILLED → filled con precio; no existe → 404', async () => {
    const o = await webull.consultarOrden('wheel-abc-abrir');
    assert.deepEqual([o.id, o.status, o.filled_qty, o.filled_avg_price], ['wheel-abc-abrir', 'filled', '1', '4.95']);
    assert.equal((await webull.consultarOrdenPorClienteId('wheel-abc-abrir')).status, 'filled');
    await assert.rejects(webull.consultarOrden('no-existe'), (e) => e.output.statusCode === 404);
});

test('listarOrdenes: open usa open-orders; closed filtra filled/canceled del historial', async () => {
    assert.deepEqual((await webull.listarOrdenes({ status: 'open' })).map((o) => o.id), ['ratio-y-abrir-1']);
    assert.deepEqual((await webull.listarOrdenes({ status: 'closed' })).map((o) => [o.id, o.status]), [['wheel-abc-abrir', 'filled'], ['pmcc-x-abrir', 'canceled']]);
});

test('estadoAlpaca traduce los status de Webull', () => {
    assert.deepEqual(['FILLED', 'PARTIAL_FILLED', 'CANCELLED', 'FAILED', 'SUBMITTED', 'PENDING'].map(webull.estadoAlpaca),
        ['filled', 'partially_filled', 'canceled', 'rejected', 'new', 'pending_new']);
});

test('cancelarOrden → POST /trading/orders/cancel con account_id y client_order_id', async () => {
    assert.deepEqual(await webull.cancelarOrden('ratio-y-abrir-1'), { id: 'ratio-y-abrir-1', cancelada: true });
    assert.deepEqual(wb.peticiones.at(-1).body, { account_id: 'WB-PAPER-1', client_order_id: 'ratio-y-abrir-1' });
});

test('obtenerCadena: contratos filtrados → OCC con bid/ask, delta, IV y volumen', async () => {
    const { snapshots } = await webull.obtenerCadena('aapl', { vencimiento: '2026-12-18', tipo: 'put', strike_gte: 160, strike_lte: 160 });
    assert.deepEqual(Object.keys(snapshots), ['AAPL261218P00160000']);
    const s = snapshots.AAPL261218P00160000;
    assert.deepEqual(s.latestQuote, { bp: 4.9, ap: 5.1 });
    assert.equal(s.greeks.delta, -0.22);
    assert.equal(s.impliedVolatility, 0.285);
    assert.equal(s.dailyBar.v, 321);
    assert.equal(s.openInterest, 1500); // Webull trae el open interest en el snapshot
    const q = wb.peticiones.find((p) => p.ruta === '/trading/instruments/options/contracts/list').query;
    assert.deepEqual([q.underlying_symbols, q.start_date, q.end_date, q.option_type], ['AAPL', '2026-12-18', '2026-12-18', 'PUT']);
});

test('obtenerSpot, obtenerBars (orden cronológico) y obtenerNoticias (solo las de la ventana)', async () => {
    assert.deepEqual(await webull.obtenerSpot(['aapl']), { AAPL: 172.45 });
    const b = await webull.obtenerBars({ symbols: ['AAPL'], limit: 2 });
    assert.deepEqual(b.AAPL.map((x) => x.c), [171, 173]);
    const n = await webull.obtenerNoticias({ symbols: ['AAPL'], horas: 72 });
    assert.deepEqual(n.map((x) => x.titular), ['Apple sube']);
    assert.equal(n[0].fuente, 'Benzinga');
});

test('obtenerNoticias: sin noticias en Webull (404 del sandbox) → 501 que lo dice, no una lista vacía inventada', async () => {
    await assert.rejects(webull.obtenerNoticias({ symbols: ['SINNOTICIAS'] }), (e) => e.output.statusCode === 501 && /Webull no ofrece noticias/.test(e.message));
});

test('obtenerDividendos: solo en efectivo, dentro del rango y con la forma de Alpaca', async () => {
    const d = await webull.obtenerDividendos('aapl', { desde: '2026-08-01', hasta: '2026-12-31' });
    assert.deepEqual(d.map((x) => [x.ex_date, x.payable_date, x.rate]), [['2026-08-10', '2026-08-13', 0.27], ['2026-11-12', '2026-11-16', 0.27]]);
    const recortado = await webull.obtenerDividendos('AAPL', { desde: '2026-11-01', hasta: '2026-12-31' });
    assert.equal(recortado.length, 1);
});

test('asignaciones/expiraciones → 501', async () => {
    await assert.rejects(webull.obtenerActividades({}), (e) => e.output.statusCode === 501);
});

test('obtenerCadena con rango de fechas: NO manda start_date/end_date (la doc dice que start_date es exacta) y filtra aquí', async () => {
    wb.peticiones.length = 0;
    await webull.obtenerCadena('aapl', { vencimiento_desde: '2026-12-01', vencimiento_hasta: '2026-12-31', tipo: 'put', strike_gte: 160, strike_lte: 160 });
    const q = wb.peticiones.find((p) => p.ruta === '/trading/instruments/options/contracts/list').query;
    assert.equal(q.start_date, undefined);
    assert.equal(q.end_date, undefined);
});

test('obtenerBars: más de 20 empresas → varios lotes de máximo 20 (límite de Webull) y count numérico', async () => {
    wb.peticiones.length = 0;
    const simbolos = Array.from({ length: 45 }, (_, i) => `T${i}`);
    await webull.obtenerBars({ symbols: simbolos, limit: 504 }).catch(() => ({}));
    const lotes = wb.peticiones.filter((p) => p.ruta === '/market-data/stocks/bars/list');
    assert.equal(lotes.length, 3);
    assert.ok(lotes.every((p) => p.body.symbols.length <= 20));
    assert.equal(typeof lotes[0].body.count, 'number');
});
