// Pruebas de la cadena en vivo, que se movió de ratioSpread.controller.js a services/cadenaVivo.service.js.
// Revisan el servicio y el controlador de GET /cadenas-opciones/:ticker/vivo (la ruta vieja de Ratio ya se quitó).
// No llaman a Alpaca (stub). Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import config from '../src/config/config.js';
import * as webull from '../src/api/v2/services/brokers/webull.adapter.js';
import { conCadenaCompleta } from '../src/api/v2/services/brokers/cadenaCompleta.js';
import { obtenerCadenaVivo } from '../src/api/v2/services/cadenaVivo.service.js';
import { getCadenaVivo } from '../src/api/v2/controllers/cadenaVivo.controller.js';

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
    // Simulamos un .env REAL con Alpaca configurado: la disponibilidad de Alpaca
    // no debe convertir a un broker desconfigurado en una petición exitosa.
    const original = {
        ALPACA_KEY_ID: config.ALPACA_KEY_ID,
        ALPACA_SECRET_KEY: config.ALPACA_SECRET_KEY,
        IBKR_ACCOUNT_ID: config.IBKR_ACCOUNT_ID,
        WEBULL_APP_KEY: config.WEBULL_APP_KEY,
        WEBULL_APP_SECRET: config.WEBULL_APP_SECRET,
    };
    try {
        config.ALPACA_KEY_ID = 'ALPACA_FAKE_TEST';
        config.ALPACA_SECRET_KEY = 'ALPACA_FAKE_TEST';
        config.IBKR_ACCOUNT_ID = '';
        config.WEBULL_APP_KEY = '';
        config.WEBULL_APP_SECRET = '';
        await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'ibkr' }), (e) => e.output.statusCode === 503);
        await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'webull' }), (e) => e.output.statusCode === 503);
    } finally {
        Object.assign(config, original);
    }
});

test('controlador de /cadenas-opciones/:ticker/vivo responde 200 con los contratos y sin aviso de obsoleta', async () => {
    prepararBroker();
    const res = respuesta();
    await getCadenaVivo({ params: { ticker: 'AAPL' }, query: {}, baseUrl: '/api/v2/cadenas-opciones' }, res, (e) => { throw e; });
    assert.equal(res.codigo, 200);
    assert.equal(res.cabeceras.Deprecation, undefined);
    assert.equal(res.cuerpo.data.contratos.length, 1);
});


test('Cadena Webull: un error de datos 502 sí permite el respaldo de Alpaca, pero no oculta un 503', async () => {
    prepararBroker();
    const original = {
        ALPACA_KEY_ID: config.ALPACA_KEY_ID,
        ALPACA_SECRET_KEY: config.ALPACA_SECRET_KEY,
    };
    const anteriorCadena = webull.obtenerCadena;
    const anteriorSpot = webull.obtenerSpot;
    const anterioresBars = [webull.obtenerBars, alpaca.obtenerBars];
    try {
        config.ALPACA_KEY_ID = 'ALPACA_FAKE_TEST';
        config.ALPACA_SECRET_KEY = 'ALPACA_FAKE_TEST';
        webull.obtenerCadena = async () => {
            const e = new Error('Webull sin datos de opciones');
            e.output = { statusCode: 502 };
            throw e;
        };
        webull.obtenerSpot = async () => ({ AAPL: 345 });
        webull.obtenerBars = async () => ({ AAPL: [] });
        alpaca.obtenerBars = async () => ({ AAPL: [] });
        const r = await obtenerCadenaVivo('AAPL', { broker: 'webull' });
        assert.equal(r.broker, 'webull');
        assert.equal(r.total, 1);
    } finally {
        webull.obtenerCadena = anteriorCadena;
        webull.obtenerSpot = anteriorSpot;
        [webull.obtenerBars, alpaca.obtenerBars] = anterioresBars;
        Object.assign(config, original);
    }
});


test('Un broker no configurado nunca queda oculto por respaldo de spot, barras o cadena', async () => {
    const antes = [config.ALPACA_KEY_ID, config.ALPACA_SECRET_KEY];
    try {
        config.ALPACA_KEY_ID = 'FAKE_TEST';
        config.ALPACA_SECRET_KEY = 'FAKE_TEST';
        const desconfigurado = async () => {
            const error = new Error('Faltan credenciales del broker');
            error.output = { statusCode: 503 };
            throw error;
        };
        const broker = conCadenaCompleta({
            obtenerSpot: desconfigurado,
            obtenerBars: desconfigurado,
            obtenerCadena: desconfigurado,
        }, 'webull');
        for (const llamada of [
            () => broker.obtenerSpot(['AAPL']),
            () => broker.obtenerBars({ symbols: ['AAPL'] }),
            () => broker.obtenerCadena('AAPL'),
        ]) {
            await assert.rejects(llamada(), (e) => e.output.statusCode === 503);
        }
    } finally {
        [config.ALPACA_KEY_ID, config.ALPACA_SECRET_KEY] = antes;
    }
});
