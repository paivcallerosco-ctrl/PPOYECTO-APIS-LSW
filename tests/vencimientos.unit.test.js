// Pruebas de GET /cadenas-opciones/:ticker/vencimientos (services/vencimientos.service.js) sin red: los contratos de
// Alpaca se reemplazan con un stub. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as datos from '../src/api/v2/services/brokers/alpaca.datos.js';
import { agruparVencimientos, obtenerVencimientos, limpiarCacheVencimientos, DIAS_MAX, MAX_DIAS_CONTRATO, DIAS_POR_DEFECTO } from '../src/api/v2/services/vencimientos.service.js';

const esBoom = (status) => (e) => e.isBoom && e.output.statusCode === status;
beforeEach(() => limpiarCacheVencimientos());

test('agruparVencimientos: una fila por fecha, ordenada, con días, tipo y contratos', () => {
    const c = (expiration_date) => ({ expiration_date });
    const r = agruparVencimientos([c('2026-12-18'), c('2026-11-27'), c('2026-12-18'), c('2026-12-31'), c('2026-11-18'), c('basura')], '2026-11-19');
    assert.deepEqual(r, [
        { fecha: '2026-11-27', dias: 8, tipo: 'SEMANAL', contratos: 1 },
        { fecha: '2026-12-18', dias: 29, tipo: 'MENSUAL', contratos: 2 },
        { fecha: '2026-12-31', dias: 42, tipo: 'TRIMESTRAL', contratos: 1 },
    ]);
});

test('obtenerVencimientos: pide solo calls en la ventana y usa caché', async (t) => {
    const llamadas = [];
    t.mock.method(datos, 'obtenerContratos', async (ticker, opc) => {
        llamadas.push({ ticker, ...opc });
        return [{ expiration_date: '2026-11-20' }, { expiration_date: '2026-12-18' }];
    });
    const ahora = new Date('2026-11-19T15:00:00Z');
    const r = await obtenerVencimientos('aapl', { dias: '60' }, ahora);
    assert.equal(r.ticker, 'AAPL');
    assert.equal(r.total, 2);
    assert.deepEqual(llamadas[0], { ticker: 'AAPL', desde: '2026-11-19', hasta: '2027-01-18', tipo: 'call' });
    await obtenerVencimientos('AAPL', { dias: '60' }, ahora);
    assert.equal(llamadas.length, 1, 'la segunda vez sale de la caché');
});

test('máximo 1 año: 365 es el tope y el valor por defecto', async (t) => {
    assert.equal(MAX_DIAS_CONTRATO, 365);
    assert.equal(DIAS_MAX, 365);
    assert.equal(DIAS_POR_DEFECTO, 365);
    const pedidas = [];
    t.mock.method(datos, 'obtenerContratos', async (_t, opc) => { pedidas.push(opc); return [{ expiration_date: '2027-06-18' }]; });
    await obtenerVencimientos('AAPL', {}, new Date('2026-11-19T15:00:00Z'));
    assert.equal(pedidas[0].hasta, '2027-11-19');
    await assert.rejects(obtenerVencimientos('AAPL', { dias: '366' }), esBoom(400));
});

test('obtenerVencimientos: validaciones y 404 sin opciones listadas', async (t) => {
    t.mock.method(datos, 'obtenerContratos', async () => []);
    await assert.rejects(obtenerVencimientos('', {}), esBoom(400));
    await assert.rejects(obtenerVencimientos('AA$', {}), esBoom(400));
    await assert.rejects(obtenerVencimientos('AAPL', { dias: '0' }), esBoom(400));
    await assert.rejects(obtenerVencimientos('AAPL', { dias: String(DIAS_MAX + 1) }), esBoom(400));
    await assert.rejects(obtenerVencimientos('AAPL', { dias: 'x' }), esBoom(400));
    await assert.rejects(obtenerVencimientos('XYZ', {}), esBoom(404));
});
