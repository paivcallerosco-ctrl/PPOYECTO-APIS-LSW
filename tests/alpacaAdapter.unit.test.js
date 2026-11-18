// Pruebas del adaptador de Alpaca (services/brokers/alpaca.adapter.js) sin red: fetch se reemplaza por un stub
// que responde como Alpaca. Revisan URLs, paginación y que los errores se conviertan en 502/503.
// Correr con: npm run test:unit
import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import config from '../src/config/config.js';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';

const fetchOriginal = globalThis.fetch;
let pedidas;
const responder = (fn) => {
    globalThis.fetch = async (url, opciones = {}) => {
        pedidas.push({ url: String(url), opciones });
        const { status = 200, body = {} } = await fn(String(url), opciones);
        return new Response(JSON.stringify(body), { status });
    };
};

beforeEach(() => {
    pedidas = [];
    config.ALPACA_KEY_ID = 'PK_PRUEBA';
    config.ALPACA_SECRET_KEY = 'SECRETO_PRUEBA';
});
after(() => { globalThis.fetch = fetchOriginal; });

test('sin llaves → 503 y no se llama a Alpaca', async () => {
    config.ALPACA_KEY_ID = '';
    responder(() => ({}));
    await assert.rejects(alpaca.obtenerCuenta(), (e) => e.output.statusCode === 503);
    assert.equal(pedidas.length, 0);
});

test('manda las llaves en las cabeceras y pide /v2/account', async () => {
    responder(() => ({ body: { cash: '1000' } }));
    const r = await alpaca.obtenerCuenta();
    assert.equal(r.cash, '1000');
    assert.ok(pedidas[0].url.endsWith('/v2/account'));
    assert.equal(pedidas[0].opciones.headers['APCA-API-KEY-ID'], 'PK_PRUEBA');
});

test('un error de Alpaca (HTTP 403) se convierte en 502 con el motivo', async () => {
    responder(() => ({ status: 403, body: { message: 'forbidden' } }));
    await assert.rejects(alpaca.obtenerPosiciones(), (e) => e.output.statusCode === 502 && /forbidden/.test(e.message));
});

test('obtenerCadena junta las páginas (next_page_token) y manda los filtros', async () => {
    responder((url) => (url.includes('page_token=p2')
        ? { body: { snapshots: { B: { x: 2 } } } }
        : { body: { snapshots: { A: { x: 1 } }, next_page_token: 'p2' } }));
    const r = await alpaca.obtenerCadena('aapl', { vencimiento: '2026-12-18', tipo: 'PUT', strike_gte: 300, strike_lte: 340 });
    assert.deepEqual(Object.keys(r.snapshots), ['A', 'B']);
    const u = new URL(pedidas[0].url);
    assert.ok(u.pathname.endsWith('/v1beta1/options/snapshots/AAPL'));
    assert.equal(u.searchParams.get('type'), 'put');
    assert.equal(u.searchParams.get('expiration_date_gte'), '2026-12-18');
    assert.equal(u.searchParams.get('strike_price_lte'), '340');
});

test('obtenerSpot regresa el último precio por ticker', async () => {
    responder(() => ({ body: { AAPL: { latestTrade: { p: 345.1 } }, MSFT: { latestQuote: { ap: 410 } } } }));
    assert.deepEqual(await alpaca.obtenerSpot(['aapl', 'msft']), { AAPL: 345.1, MSFT: 410 });
});

test('enviarOrden hace POST con el cuerpo; consultarOrdenPorClienteId usa orders:by_client_order_id', async () => {
    responder(() => ({ body: { id: 'o1', status: 'accepted' } }));
    await alpaca.enviarOrden({ symbol: 'X', client_order_id: 'wheel-1-abrir' });
    assert.equal(pedidas[0].opciones.method, 'POST');
    assert.equal(JSON.parse(pedidas[0].opciones.body).client_order_id, 'wheel-1-abrir');
    await alpaca.consultarOrdenPorClienteId('wheel-1-abrir');
    assert.match(pedidas[1].url, /\/v2\/orders:by_client_order_id\?client_order_id=wheel-1-abrir$/);
});

test('obtenerActividades pide OPASN y OPEXP y pagina con el id de la última', async () => {
    const lote = (n, desde) => Array.from({ length: n }, (_, i) => ({ id: `act-${desde + i}`, activity_type: 'OPEXP' }));
    responder((url) => ({ body: url.includes('page_token') ? lote(3, 100) : lote(100, 0) }));
    const r = await alpaca.obtenerActividades({ desde: '2026-11-01' });
    assert.equal(r.length, 103);
    const u = new URL(pedidas[0].url);
    assert.equal(u.searchParams.get('activity_types'), 'OPASN,OPEXP');
    assert.equal(new URL(pedidas[1].url).searchParams.get('page_token'), 'act-99');
});

test('obtenerBars junta las barras por símbolo y se queda con las últimas "limit"', async () => {
    responder(() => ({ body: { bars: { AAPL: [{ c: 1 }, { c: 2 }, { c: 3 }] } } }));
    const r = await alpaca.obtenerBars({ symbols: ['AAPL'], limit: 2 });
    assert.deepEqual(r.AAPL.map((b) => b.c), [2, 3]);
});

test('si Alpaca no responde a tiempo → 502', async () => {
    globalThis.fetch = async () => { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; };
    await assert.rejects(alpaca.obtenerCuenta(), (e) => e.output.statusCode === 502 && /no respondió/.test(e.message));
});

test('si fallan todos los lotes de barras, entrega el error 502 en vez de fingir un resultado vacío', async () => {
    responder(() => ({ status: 504, body: { message: 'datos no disponibles' } }));
    await assert.rejects(alpaca.obtenerBars({ symbols: ['NVDA'], dias: 50 }),
        (e) => e.output?.statusCode === 502 && /datos no disponibles/.test(e.message));
});

test('si solo falla un lote de barras, conserva los símbolos de los lotes exitosos', async () => {
    responder((url) => ({ status: url.includes('symbol') && url.includes('T000') ? 504 : 200,
        body: { bars: { NVDA: [{ c: 123 }] } } }));
    const lista = [...Array.from({ length: 100 }, (_, i) => `T${String(i).padStart(3, '0')}`), 'NVDA'];
    const r = await alpaca.obtenerBars({ symbols: lista, limit: 10 });
    assert.equal(r.NVDA?.[0]?.c, 123);
});
