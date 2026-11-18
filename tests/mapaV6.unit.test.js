import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as brokers from '../src/api/v2/services/brokers/index.js';
import * as mapa from '../src/api/v2/services/mapaMercado.service.js';
import { recomendacionesEvaluadas } from '../src/api/v2/services/diagnostico.service.js';

import Etiqueta from '../src/api/v2/models/Etiqueta.js';
import * as alpacaUniverso from '../src/api/v2/services/brokers/alpaca.universo.js';
import { reiniciarUniverso } from '../src/api/v2/services/universo.service.js';
import { reiniciarSectores, sectorDeSic } from '../src/api/v2/services/sectores.service.js';

const anterior = brokers.getBrokerDatos;
after(() => { brokers.getBrokerDatos = anterior; });

// Sin universo automático (Alpaca no responde y no hay lista guardada): el mapa usa la lista fija UNIVERSO_MAPA
const sinUniversoAuto = () => {
    reiniciarUniverso();
    Etiqueta.findOne = () => ({ lean: async () => null });
    alpacaUniverso.obtenerActivosConOpciones = async () => { throw new Error('sin Alpaca en la prueba'); };
};
beforeEach(sinUniversoAuto);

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

test('mapa: usa las empresas más negociadas de Alpaca, con nombre de la lista conocida o de Alpaca y sector u "Otros"', async () => {
    const secAntes = process.env.SEC_USER_AGENT;
    process.env.SEC_USER_AGENT = ''; // sin SEC en la prueba: las empresas nuevas quedan en "Otros"
    reiniciarUniverso();
    reiniciarSectores();
    const guardado = { AUTO: { valor: ['NVDA', 'TM'], updatedAt: new Date() }, NOMBRES: { valor: { NVDA: 'NVIDIA Corporation', TM: 'Toyota Motor Corporation' } } };
    Etiqueta.findOne = ({ clave }) => ({ lean: async () => (clave === 'universo_auto' ? guardado.AUTO : clave === 'universo_auto_nombres' ? guardado.NOMBRES : null) });
    const vela = [{ t: '2026-11-16T05:00:00Z', c: 90, v: 300 }, { t: '2026-11-17T05:00:00Z', c: 100, v: 200 }];
    let pedidos = [];
    brokers.getBrokerDatos = () => ({ obtenerBars: async ({ symbols }) => { pedidos = symbols; return { NVDA: vela, TM: vela }; } });

    const r = await mapa.obtenerMapa({ refrescar: 'true' });
    process.env.SEC_USER_AGENT = secAntes ?? '';
    assert.deepEqual(pedidos, ['NVDA', 'TM']);
    assert.equal(r.universo, 'alpaca');
    const nvda = r.empresas.find((e) => e.ticker === 'NVDA');
    const tm = r.empresas.find((e) => e.ticker === 'TM');
    assert.deepEqual([nvda.nombre, nvda.sector], ['NVIDIA', 'Tecnología']);       // de la lista conocida
    assert.deepEqual([tm.nombre, tm.sector], ['Toyota Motor Corporation', 'Otros']); // de Alpaca, sector aún sin SEC
});

test('sectores: el código SIC de la SEC se traduce al sector del mapa', () => {
    assert.equal(sectorDeSic(3674), 'Tecnología');        // semiconductores
    assert.equal(sectorDeSic(7372), 'Tecnología');        // software
    assert.equal(sectorDeSic(2834), 'Salud');             // farmacéuticas
    assert.equal(sectorDeSic(3711), 'Consumo cíclico');   // autos (Toyota, Tesla)
    assert.equal(sectorDeSic(6022), 'Financiero');        // bancos
    assert.equal(sectorDeSic(6798), 'Inmobiliario');      // REITs
    assert.equal(sectorDeSic(1311), 'Energía');           // petróleo y gas
    assert.equal(sectorDeSic(4911), 'Servicios públicos');
    assert.equal(sectorDeSic(4813), 'Comunicaciones');
    assert.equal(sectorDeSic(null), 'Otros');
});
