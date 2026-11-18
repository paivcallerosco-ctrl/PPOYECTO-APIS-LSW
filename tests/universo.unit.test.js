// Pruebas del universo automático de las recomendaciones (services/universo.service.js).
// No llaman a Alpaca ni a MongoDB: los datos se reemplazan por valores fijos. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Etiqueta from '../src/api/v2/models/Etiqueta.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as alpacaUniverso from '../src/api/v2/services/brokers/alpaca.universo.js';
import {
    elegirEmpresas, obtenerUniversoAuto, reiniciarUniverso, TAMANO_UNIVERSO, CLAVE_ETIQUETA,
} from '../src/api/v2/services/universo.service.js';
import { obtenerRecomendaciones } from '../src/api/v2/services/recomendaciones.service.js';

const activo = (symbol, extra = {}) => ({ symbol, name: `${symbol} Inc`, exchange: 'NASDAQ', tradable: true, ...extra });
// n empresas válidas (ZAA, ZBA, ZCA…): la primera es la más negociada
const muchas = (n) => Array.from({ length: n }, (_, i) => activo(`Z${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26) % 26)}`));
const volumenesDe = (lista) => Object.fromEntries(lista.map((a, i) => [a.symbol, { precio: 50, volumen_usd: 1e9 - i }]));

let guardado;   // etiqueta "universo_auto" (lista de tickers)
let nombres;    // etiqueta "universo_auto_nombres"

beforeEach(() => {
    reiniciarUniverso();
    guardado = null;
    nombres = null;
    Etiqueta.findOne = ({ clave }) => ({ lean: async () => (clave === CLAVE_ETIQUETA ? guardado : nombres) });
    Etiqueta.findOneAndUpdate = async (filtro, cambio) => {
        const doc = { clave: filtro.clave, valor: cambio.$set.valor, updatedAt: new Date() };
        if (filtro.clave === CLAVE_ETIQUETA) guardado = doc; else nombres = doc;
    };
});

test('elegirEmpresas: quita OTC, no operables, ETFs, tickers raros y acciones de centavos', () => {
    const activos = [
        activo('AAPL'),
        activo('BRK.B', { exchange: 'NYSE' }),
        activo('OTCX', { exchange: 'OTC' }),
        activo('NOPE', { tradable: false }),
        activo('SPY', { name: 'SPDR S&P 500 ETF Trust', exchange: 'ARCA' }),
        activo('TQQQ', { name: 'ProShares UltraPro QQQ' }),
        activo('ABCDWS'),       // warrant (6 letras)
        activo('PENNY'),
    ];
    const volumenes = {
        AAPL: { precio: 200, volumen_usd: 5e9 }, 'BRK.B': { precio: 400, volumen_usd: 1e9 },
        OTCX: { precio: 10, volumen_usd: 9e9 }, NOPE: { precio: 10, volumen_usd: 9e9 },
        SPY: { precio: 500, volumen_usd: 9e10 }, TQQQ: { precio: 60, volumen_usd: 9e9 },
        ABCDWS: { precio: 10, volumen_usd: 9e9 }, PENNY: { precio: 2, volumen_usd: 9e9 },
    };
    assert.deepEqual(elegirEmpresas(activos, volumenes), ['AAPL', 'BRK.B']);
});

test('elegirEmpresas: ordena por volumen en dólares (mayor primero) y se queda con las primeras', () => {
    const activos = [activo('AAA'), activo('BBB'), activo('CCC')];
    const volumenes = { AAA: { precio: 10, volumen_usd: 1 }, BBB: { precio: 10, volumen_usd: 3 }, CCC: { precio: 10, volumen_usd: 2 } };
    assert.deepEqual(elegirEmpresas(activos, volumenes, 2), ['BBB', 'CCC']);
});

test('primera vez: arma la lista con Alpaca (tope de 500) y la guarda en Mongo', async () => {
    const lista = muchas(650);
    let pedidas = 0;
    alpacaUniverso.obtenerActivosConOpciones = async () => lista;
    alpacaUniverso.obtenerVolumenes = async (tickers) => { pedidas = tickers.length; return volumenesDe(lista); };

    const u = await obtenerUniversoAuto();
    assert.equal(pedidas, 650);
    assert.equal(u.tickers.length, TAMANO_UNIVERSO);
    assert.equal(u.tickers[0], lista[0].symbol); // la más negociada va primero
    assert.equal(guardado.clave, CLAVE_ETIQUETA);
    assert.equal(guardado.valor.length, TAMANO_UNIVERSO);
    assert.equal(u.nombres[lista[0].symbol], `${lista[0].symbol} Inc`); // nombre de Alpaca, para el mapa
    assert.equal(Object.keys(nombres.valor).length, TAMANO_UNIVERSO);
});

test('lista guardada de hoy: se usa sin llamar a Alpaca', async () => {
    guardado = { valor: ['xxx', 'YYY'], updatedAt: new Date() };
    alpacaUniverso.obtenerActivosConOpciones = async () => { throw new Error('no debería llamarse'); };
    const u = await obtenerUniversoAuto();
    assert.deepEqual(u.tickers, ['XXX', 'YYY']);
});

test('Alpaca falla y no hay lista guardada: regresa null (recomendaciones usa la lista de respaldo)', async () => {
    alpacaUniverso.obtenerActivosConOpciones = async () => { throw new Error('Alpaca caído'); };
    assert.equal(await obtenerUniversoAuto(), null);
});

test('Alpaca regresa casi nada: no se reemplaza la lista que ya había', async () => {
    guardado = { valor: ['OLD'], updatedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000) }; // vieja: se intenta rearmar
    alpacaUniverso.obtenerActivosConOpciones = async () => [activo('AAA')];
    alpacaUniverso.obtenerVolumenes = async () => ({ AAA: { precio: 10, volumen_usd: 1 } });
    const u = await obtenerUniversoAuto();
    assert.deepEqual(u.tickers, ['OLD']);
    await new Promise((r) => setTimeout(r, 10)); // deja terminar el rearmado en segundo plano
    assert.deepEqual(guardado.valor, ['OLD']);
});

test('GET /recomendaciones usa el universo automático y pide precios en lotes de 100', async () => {
    const lista = muchas(250);
    alpacaUniverso.obtenerActivosConOpciones = async () => lista;
    alpacaUniverso.obtenerVolumenes = async () => volumenesDe(lista);
    const lotes = [];
    alpaca.obtenerSpot = async (t) => { lotes.push(t.length); return Object.fromEntries(t.map((x) => [x, 50])); };
    alpaca.obtenerBars = async () => ({});
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    alpaca.obtenerCadena = async () => ({ snapshots: {} });
    const noticias = [];
    alpaca.obtenerNoticias = async ({ symbols }) => { noticias.push(symbols.length); return []; };

    const r = await obtenerRecomendaciones({ refrescar: true });
    assert.equal(r.universo, 250);
    assert.equal(r.universo_fuente, 'automatico');
    assert.deepEqual(lotes, [100, 100, 50]);
    assert.deepEqual(noticias, [100, 100, 50]);
});
