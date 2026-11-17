// Pruebas de la cadena en vivo, que se movió de ratioSpread.controller.js a services/cadenaVivo.service.js.
// Revisan el servicio y el controlador de GET /cadenas-opciones/:ticker/vivo (la ruta vieja de Ratio ya se quitó).
// No llaman a Alpaca (stub). Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import config from '../src/config/config.js';
import { obtenerCadenaVivo } from '../src/api/v1/services/cadenaVivo.service.js';
import { getCadenaVivo } from '../src/api/v1/controllers/cadenaVivo.controller.js';

const venc = new Date(Date.now() + 30 * 864e5);
const yymmdd = venc.toISOString().slice(2, 10).replace(/-/g, '');
const OCC = `AAPL${yymmdd}C00350000`;

const prepararBroker = () => {
    alpaca.obtenerCadena = async () => ({
        snapshots: {
            [OCC]: {
                latestQuote: { bp: 9.8, ap: 10.2 },
                greeks: { delta: 0.45, gamma: 0.02, theta: -0.1, vega: 0.4, rho: 0.1 },
                impliedVolatility: 0.3,
                dailyBar: { v: 1234 },
            },
            BASURA: {}, // símbolo que no es OCC: se ignora
        },
    });
    alpaca.obtenerSpot = async () => ({ AAPL: 345 });
};

// res falso de Express
const respuesta = () => {
    const r = { cabeceras: {}, codigo: null, cuerpo: null };
    r.set = (k, v) => { r.cabeceras[k] = v; return r; };
    r.status = (c) => { r.codigo = c; return r; };
    r.json = (b) => { r.cuerpo = b; return r; };
    return r;
};

test('obtenerCadenaVivo: arma el contrato con bid/ask, prima media, griegas de Alpaca y valuación F0', async () => {
    prepararBroker();
    const r = await obtenerCadenaVivo('aapl', { tipo: 'CALL' });

    assert.equal(r.ticker, 'AAPL');
    assert.equal(r.precio_spot, 345);
    assert.equal(r.total, 1);
    const c = r.contratos[0];
    assert.equal(c.occ, OCC);
    assert.equal(c.strike, 350);
    assert.equal(c.tipo, 'CALL');
    assert.equal(c.prima, 10);
    assert.equal(c.volumen, 1234);
    assert.equal(c.alpaca.delta, 0.45);
    assert.ok(c.f0.precio_black_scholes > 0);
    assert.ok(c.f0.delta > 0 && c.f0.delta < 1);
    assert.ok(Math.abs(c.f0.iv - 0.3) < 0.1); // la IV que despeja el F0 con la prima 10 queda cerca de la de Alpaca
});

test('obtenerCadenaVivo: ticker inválido o broker desconocido → 400; Webull o IBKR sin configurar → 503', async () => {
    prepararBroker();
    await assert.rejects(obtenerCadenaVivo('AAPL;DROP', {}), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'tdameritrade' }), (e) => e.output.statusCode === 400);
    const cuentaIbkr = config.IBKR_ACCOUNT_ID;
    config.IBKR_ACCOUNT_ID = '';
    await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'ibkr' }), (e) => e.output.statusCode === 503);
    config.IBKR_ACCOUNT_ID = cuentaIbkr;
    // Sin llaves de Webull (aunque el .env de quien corre la prueba sí las tenga) → 503 y no se llama a Webull
    const llavesWebull = [config.WEBULL_APP_KEY, config.WEBULL_APP_SECRET];
    config.WEBULL_APP_KEY = '';
    config.WEBULL_APP_SECRET = '';
    try {
        await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'webull' }), (e) => e.output.statusCode === 503);
    } finally {
        [config.WEBULL_APP_KEY, config.WEBULL_APP_SECRET] = llavesWebull;
    }
});

test('controlador de /cadenas-opciones/:ticker/vivo responde 200 con los contratos y sin aviso de obsoleta', async () => {
    prepararBroker();
    const res = respuesta();
    await getCadenaVivo({ params: { ticker: 'AAPL' }, query: {}, baseUrl: '/api/v1/cadenas-opciones' }, res, (e) => { throw e; });
    assert.equal(res.codigo, 200);
    assert.equal(res.cabeceras.Deprecation, undefined);
    assert.equal(res.cuerpo.data.contratos.length, 1);
});
