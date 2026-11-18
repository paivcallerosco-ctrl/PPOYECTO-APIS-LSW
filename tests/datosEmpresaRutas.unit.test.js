// Pruebas por HTTP de las rutas de datos de empresa (/calendario, /opciones/actividad-inusual, /financiero,
// /volatilidad): el servidor se levanta dentro de la prueba, sin Mongo real ni Alpaca (stubs). Revisan códigos HTTP y
// el formato { message, data, success, fail }. Correr con: npm run test:unit
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.CONNECTION_STRING = 'mongodb://127.0.0.1:9/pruebas?serverSelectionTimeoutMS=200';
process.env.ALPACA_KEY_ID = 'PRUEBA';
process.env.ALPACA_SECRET_KEY = 'PRUEBA';
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
delete process.env.FINNHUB_API_KEY;

let servidor;
let api;
let alpaca;
let datos;

before(async () => {
    const errorOriginal = console.error;
    console.error = () => {};
    const { default: app } = await import('../src/app.js');
    alpaca = await import('../src/api/v2/services/brokers/alpaca.adapter.js');
    datos = await import('../src/api/v2/services/brokers/alpaca.datos.js');
    await new Promise((r) => { servidor = app.listen(0, r); });
    api = `http://127.0.0.1:${servidor.address().port}/api/v2`;
    setTimeout(() => { console.error = errorOriginal; }, 1000);
});

after(async () => {
    await new Promise((r) => servidor.close(r));
    const { default: mongoose } = await import('mongoose');
    await mongoose.disconnect().catch(() => {});
});

const pedir = async (ruta, init) => {
    const res = await fetch(`${api}${ruta}`, init);
    return { status: res.status, body: await res.json() };
};

test('las 4 rutas responden 400 sin ticker, con formato FAIL', async () => {
    for (const ruta of ['/calendario', '/opciones/actividad-inusual', '/financiero', '/volatilidad', '/volatilidad/iv-rank']) {
        const r = await pedir(ruta);
        assert.equal(r.status, 400, ruta);
        assert.equal(r.body.success, false, ruta);
        assert.match(r.body.message, /ticker/i, ruta);
    }
});

test('GET /calendario con Alpaca simulado → 200 con OPEX y dividendo', async (t) => {
    t.mock.method(datos, 'obtenerDividendos', async () => [{ ex_date: '2099-01-02', payable_date: '2099-01-20', rate: 0.25 }]);
    const r = await pedir('/calendario?ticker=wmt');
    assert.equal(r.status, 200);
    assert.equal(r.body.success, true);
    assert.equal(r.body.data.ticker, 'WMT');
    assert.equal(r.body.data.opex.length, 3);
    assert.equal(r.body.data.dividendos.proximo.ex_dividendo, '2099-01-02');
    assert.equal(r.body.data.resultados, null);
});

test('GET /opciones/actividad-inusual: dias fuera de rango → 400; Alpaca caído → 502 sin detalles internos', async (t) => {
    assert.equal((await pedir('/opciones/actividad-inusual?ticker=WMT&dias=500')).status, 400);
    const boom = (await import('@hapi/boom')).default;
    t.mock.method(alpaca, 'obtenerCadena', async () => { throw boom.badGateway('Alpaca: HTTP 500'); });
    t.mock.method(datos, 'obtenerContratos', async () => []);
    const r = await pedir('/opciones/actividad-inusual?ticker=WMT');
    assert.equal(r.status, 502);
    assert.equal(r.body.success, false);
});

test('GET /financiero sin SEC_USER_AGENT → 503 con mensaje en español', async () => {
    const antes = process.env.SEC_USER_AGENT;
    delete process.env.SEC_USER_AGENT;
    const r = await pedir('/financiero?ticker=WMT');
    assert.equal(r.status, 503);
    assert.match(r.body.message, /SEC_USER_AGENT/);
    if (antes !== undefined) process.env.SEC_USER_AGENT = antes;
});

test('POST /volatilidad/registrar pide token (401); GET /volatilidad/iv-rank sin base → 503', async () => {
    const r = await pedir('/volatilidad/registrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tickers: ['WMT'] }) });
    assert.equal(r.status, 401);
    const k = await pedir('/volatilidad/iv-rank?ticker=WMT');
    assert.equal(k.status, 503);
});
