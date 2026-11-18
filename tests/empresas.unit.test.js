// Pruebas de GET /empresas/:ticker/nombre (services/empresas.service.js).
// No llaman a Alpaca: la respuesta se reemplaza por valores fijos. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import boom from '@hapi/boom';
import * as alpacaUniverso from '../src/api/v2/services/brokers/alpaca.universo.js';
import { limpiarNombre, obtenerNombre, reiniciarNombres } from '../src/api/v2/services/empresas.service.js';

let llamadas;

beforeEach(() => {
    reiniciarNombres();
    llamadas = 0;
    alpacaUniverso.obtenerActivo = async (t) => {
        llamadas++;
        if (t === 'NOEXISTE') throw boom.notFound('Alpaca no tiene esa empresa.');
        return { symbol: t, name: 'Toyota Motor Corporation American Depositary Shares', exchange: 'NYSE', tradable: true };
    };
});

test('limpiarNombre: quita lo que Alpaca agrega al nombre', () => {
    assert.equal(limpiarNombre('Toyota Motor Corporation American Depositary Shares'), 'Toyota Motor Corporation');
    assert.equal(limpiarNombre('Alphabet Inc. Class A Common Stock'), 'Alphabet Inc.');
    assert.equal(limpiarNombre('Apple Inc. Common Stock'), 'Apple Inc.');
    assert.equal(limpiarNombre('Taiwan Semiconductor Manufacturing Company Ltd. Sponsored ADR'), 'Taiwan Semiconductor Manufacturing Company Ltd.');
    assert.equal(limpiarNombre('United Parcel Service, Inc. Common Stock'), 'United Parcel Service, Inc.');
    assert.equal(limpiarNombre(''), '');
});

test('regresa el nombre limpio y la segunda vez no vuelve a llamar a Alpaca', async () => {
    const r = await obtenerNombre(' tm ');
    assert.equal(r.ticker, 'TM');
    assert.equal(r.nombre, 'Toyota Motor Corporation');
    assert.equal(r.bolsa, 'NYSE');
    assert.equal(r.desde_memoria, false);

    const otra = await obtenerNombre('TM');
    assert.equal(otra.desde_memoria, true);
    assert.equal(llamadas, 1);
});

test('ticker inválido → 400; Alpaca no la tiene → 404', async () => {
    await assert.rejects(obtenerNombre('12$'), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerNombre('NOEXISTE'), (e) => e.output.statusCode === 404);
});
