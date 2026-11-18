import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as brokers from '../src/api/v1/services/brokers/index.js';
import * as mapa from '../src/api/v1/services/mapaMercado.service.js';
import { recomendacionesEvaluadas } from '../src/api/v1/services/diagnostico.service.js';

const anterior = brokers.getBrokerDatos;
after(() => { brokers.getBrokerDatos = anterior; });

test('mapa: si ningún ticker trae velas, responde 502 y no aparenta ser un mapa vacío válido', async () => {
    brokers.getBrokerDatos = () => ({ obtenerBars: async () => ({}) });
    await assert.rejects(mapa.obtenerMapa({ refrescar: 'true' }),
        (e) => e.output?.statusCode === 502 && /velas válidas/.test(e.message));
});

test('mapa: aun si solo una empresa entrega velas, conserva esa empresa', async () => {
    brokers.getBrokerDatos = () => ({ obtenerBars: async () => ({ AAPL: [
        { t: '2026-11-16T05:00:00Z', c: 90, v: 300 },
        { t: '2026-11-17T05:00:00Z', c: 100, v: 200 },
    ] }) });
    const r = await mapa.obtenerMapa({ refrescar: 'true' });
    assert.equal(r.total, 1);
    assert.equal(r.empresas[0].ticker, 'AAPL');
});

test('diagnóstico: cero estrategias aptas no implica falla si las cuatro se evaluaron', () => {
    assert.equal(recomendacionesEvaluadas({ estrategias_aptas: [], estrategias_no_aptas: Array(4).fill({}) }), true);
    assert.equal(recomendacionesEvaluadas({ estrategias_aptas: [{}, {}], estrategias_no_aptas: [{}, {}] }), true);
    assert.equal(recomendacionesEvaluadas({ estrategias_aptas: [], estrategias_no_aptas: [] }), false);
    assert.equal(recomendacionesEvaluadas({}), false);
});

// El mapa debe respetar el broker de la petición y no devolver la caché de Alpaca al pedir Webull.
test('mapa: x-broker webull usa sus velas y su propia caché', async () => {
    const { conContexto } = await import('../src/middlewares/contexto.middleware.js');
    const llamados = [];
    brokers.getBrokerDatos = (nombre) => {
        llamados.push(nombre);
        return { obtenerBars: async () => ({ [nombre === 'webull' ? 'NVDA' : 'AAPL']: [
            { t: '2026-11-16T05:00:00Z', c: 90, v: 300 },
            { t: '2026-11-17T05:00:00Z', c: 100, v: 200 },
        ] }) };
    };
    const alpaca = await conContexto({ broker: 'alpaca' }, () => mapa.obtenerMapa({ refrescar: 'true' }));
    const webull = await conContexto({ broker: 'webull' }, () => mapa.obtenerMapa({ refrescar: 'true' }));
    assert.equal(alpaca.broker, 'alpaca');
    assert.equal(alpaca.empresas[0].ticker, 'AAPL');
    assert.equal(webull.broker, 'webull');
    assert.equal(webull.empresas[0].ticker, 'NVDA');
    assert.deepEqual(llamados, ['alpaca', 'webull']);
});

// Cuando se ejecuta el simulador, nunca debe identificarse el mapa como cotizaciones reales.
test('mapa: Webull simulado queda marcado de forma visible en el JSON', async () => {
    const { conContexto } = await import('../src/middlewares/contexto.middleware.js');
    const { default: config } = await import('../src/config/config.js');
    const antes = config.WEBULL_SIMULADO;
    brokers.getBrokerDatos = () => ({ obtenerBars: async () => ({ NVDA: [
        { t: '2026-11-16T05:00:00Z', c: 90, v: 300 },
        { t: '2026-11-17T05:00:00Z', c: 100, v: 200 },
    ] }) });
    try {
        config.WEBULL_SIMULADO = true;
        const r = await conContexto({ broker: 'webull' }, () => mapa.obtenerMapa({ refrescar: 'true' }));
        assert.equal(r.simulado, true);
        assert.match(r.fuente, /SIMULADO/);
        assert.match(r.nota, /DATOS SIMULADOS/);
    } finally {
        config.WEBULL_SIMULADO = antes;
    }
});
