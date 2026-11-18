// Pruebas del contrato exacto por señal (services/contratosHistoricos.service.js). No llaman a Alpaca: se simula.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { leerSenales, obtenerContratosHistoricos } from '../src/api/v2/services/contratosHistoricos.service.js';

const contrato = (symbol, strike, venc, tipo = 'call') => ({ symbol, strike_price: String(strike), expiration_date: venc, type: tipo });

test('leerSenales: lee, redondea y quita repetidas', () => {
    const r = leerSenales('2024-06-14|compra|178.5,2024-06-14|compra|178.50,2024-07-02|venta|231.123');
    assert.deepEqual(r, [
        { fecha: '2024-06-14', tipo: 'compra', precio: 178.5 },
        { fecha: '2024-07-02', tipo: 'venta', precio: 231.12 },
    ]);
});

test('leerSenales: rechaza formato, tipo, precio y exceso de señales', () => {
    for (const mala of ['hola', '2024-06-14|comprar|10', '2024-06-14|compra|0', '2024-6-14|compra|10', '']) {
        assert.throws(() => leerSenales(mala), (e) => e.output?.statusCode === 400, mala);
    }
    const muchas = Array.from({ length: 41 }, (_, i) => `2024-06-${String((i % 28) + 1).padStart(2, '0')}|compra|${100 + i}`).join(',');
    assert.throws(() => leerSenales(muchas), (e) => e.output?.statusCode === 400);
});

test('compra → CALL con el strike más cercano al precio, vencimiento cercano a 30 días y prima del día', async () => {
    const llamadas = [];
    alpaca.obtenerContratosOpcion = async (_t, f) => {
        llamadas.push(f);
        if (f.estado === 'active') return [];
        return [
            contrato('TSLA240621C00180000', 180, '2024-06-21'),   // +7 días: fuera de la ventana pero llega del mock
            contrato('TSLA240712C00180000', 180, '2024-07-12'),   // +28 días: el ideal
            contrato('TSLA240712C00175000', 175, '2024-07-12'),
            contrato('TSLA240712C00200000', 200, '2024-07-12'),
        ];
    };
    alpaca.obtenerBarrasOpcion = async () => [
        { t: '2024-06-13T04:00:00Z', c: 7.5, v: 10 },
        { t: '2024-06-14T04:00:00Z', c: 8.02, v: 1513 },
    ];
    const r = await obtenerContratosHistoricos({ ticker: 'tsla', senales: '2024-06-14|compra|178.5' });
    const c = r.contratos[0];
    assert.equal(c.exacto, true);
    assert.equal(c.simbolo, 'TSLA240712C00180000');
    assert.equal(c.tipo_opcion, 'call');
    assert.equal(c.strike, 180);
    assert.equal(c.vencimiento, '2024-07-12');
    assert.equal(c.prima, 8.02);
    assert.equal(c.fecha_prima, '2024-06-14');
    assert.equal(llamadas[0].tipo, 'call');
    assert.deepEqual(llamadas.map((l) => l.estado).sort(), ['active', 'inactive']);
});

test('venta → PUT', async () => {
    let tipoPedido = null;
    alpaca.obtenerContratosOpcion = async (_t, f) => { tipoPedido = f.tipo; return f.estado === 'inactive' ? [contrato('TSLA240802P00230000', 230, '2024-08-02', 'put')] : []; };
    alpaca.obtenerBarrasOpcion = async () => [{ t: '2024-07-02T04:00:00Z', c: 9.1, v: 5 }];
    const r = await obtenerContratosHistoricos({ ticker: 'TSLA', senales: '2024-07-02|venta|231.1' });
    assert.equal(tipoPedido, 'put');
    assert.equal(r.contratos[0].tipo_opcion, 'put');
    assert.equal(r.contratos[0].prima, 9.1);
});

test('si el contrato no operó ese día: contrato sin prima; si solo hay barras viejas (>4 días) tampoco hay prima', async () => {
    alpaca.obtenerContratosOpcion = async (_t, f) => (f.estado === 'inactive' ? [contrato('TSLA240712C00180000', 180, '2024-07-12')] : []);
    alpaca.obtenerBarrasOpcion = async () => [{ t: '2024-06-03T04:00:00Z', c: 1, v: 1 }];
    const c = (await obtenerContratosHistoricos({ ticker: 'TSLA', senales: '2024-06-14|compra|178' })).contratos[0];
    assert.equal(c.exacto, true);
    assert.equal(c.simbolo, 'TSLA240712C00180000');
    assert.equal(c.prima, null);
});

test('antes de feb 2024 no consulta a Alpaca y regresa exacto=false', async () => {
    let llamado = false;
    alpaca.obtenerContratosOpcion = async () => { llamado = true; return []; };
    const c = (await obtenerContratosHistoricos({ ticker: 'TSLA', senales: '2023-05-10|compra|170' })).contratos[0];
    assert.equal(c.exacto, false);
    assert.equal(llamado, false);
});

test('sin contratos ese día: exacto=false con motivo', async () => {
    alpaca.obtenerContratosOpcion = async () => [];
    const c = (await obtenerContratosHistoricos({ ticker: 'ZZZ', senales: '2024-06-14|compra|50' })).contratos[0];
    assert.equal(c.exacto, false);
    assert.match(c.motivo, /Sin contratos/);
});

test('ticker inválido → 400; si Alpaca falla en todas, se propaga el error real', async () => {
    await assert.rejects(obtenerContratosHistoricos({ ticker: '', senales: '2024-06-14|compra|50' }), (e) => e.output?.statusCode === 400);
    alpaca.obtenerContratosOpcion = async () => { const e = new Error('Alpaca no respondió'); e.output = { statusCode: 502 }; throw e; };
    await assert.rejects(obtenerContratosHistoricos({ ticker: 'FALLA', senales: '2024-06-14|compra|51' }), /Alpaca no respondió/);
});
