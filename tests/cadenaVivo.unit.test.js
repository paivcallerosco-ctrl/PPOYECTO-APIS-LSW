// Pruebas de la cadena en vivo, que se movió de ratioSpread.controller.js a services/cadenaVivo.service.js.
// Revisan la ruta nueva (servicio) y que la ruta vieja de Ratio siga respondiendo lo mismo con aviso de obsoleta.
// No llaman a Alpaca (stub). Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import { obtenerCadenaVivo } from '../src/api/v1/services/cadenaVivo.service.js';
import { getCadena } from '../src/api/v1/controllers/ratioSpread.controller.js';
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

test('obtenerCadenaVivo: ticker inválido o broker desconocido → 400', async () => {
    prepararBroker();
    await assert.rejects(obtenerCadenaVivo('AAPL;DROP', {}), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerCadenaVivo('AAPL', { broker: 'webull' }), (e) => e.output.statusCode === 400);
});

test('ruta vieja /estrategias/ratio-spread/cadena responde lo mismo que la nueva y avisa que es obsoleta', async () => {
    prepararBroker();
    const req = { params: { ticker: 'AAPL' }, query: {}, baseUrl: '/api/v1/estrategias/ratio-spread' };

    // Se congela el reloj: T (y con él delta, IV y precio del F0) depende del milisegundo en que se calcula.
    // Sin esto las dos llamadas salen con unos milisegundos de diferencia y los decimales no coinciden.
    const relojReal = Date.now;
    const ahora = relojReal();
    Date.now = () => ahora;
    const vieja = respuesta();
    const nueva = respuesta();
    try {
        await getCadena(req, vieja, (e) => { throw e; });
        await getCadenaVivo({ ...req, baseUrl: '/api/v1/cadenas-opciones' }, nueva, (e) => { throw e; });
    } finally {
        Date.now = relojReal;
    }

    assert.equal(vieja.codigo, 200);
    assert.equal(vieja.cabeceras.Deprecation, 'true');
    assert.equal(vieja.cabeceras.Link, '</api/v1/cadenas-opciones/AAPL/vivo>; rel="successor-version"');
    // Con el reloj congelado el cuerpo es idéntico, incluidos los decimales del F0
    assert.deepEqual(vieja.cuerpo, nueva.cuerpo);
    assert.equal(nueva.cabeceras.Deprecation, undefined);
});