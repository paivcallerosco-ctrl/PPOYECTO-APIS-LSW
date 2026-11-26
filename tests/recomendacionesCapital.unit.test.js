// Las recomendaciones NO dependen del dinero de la cuenta de cada quien (proyecto compartido, cada uno con su .env):
// con poco poder de compra la empresa se sigue recomendando y solo se avisa que no cabe.
// No llaman a Alpaca ni a MongoDB. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Etiqueta from '../src/api/v2/models/Etiqueta.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { obtenerRecomendaciones, anotarCapital, capitalRequerido } from '../src/api/v2/services/recomendaciones.service.js';
import * as alpacaUniverso from '../src/api/v2/services/brokers/alpaca.universo.js';
import { reiniciarUniverso } from '../src/api/v2/services/universo.service.js';

const PRECIOS = { AAA: 100, BBB: 100 };
const barras = (s) => Array.from({ length: 70 }, (_, i) => {
    const c = s * (1 + (i % 2 ? 0.01 : -0.01));
    return { c, h: c * 1.01, l: c * 0.99, o: c, v: 1_000_000 };
});
const venc = new Date(Date.now() + 35 * 864e5).toISOString().slice(2, 10).replace(/-/g, '');
let poder = '700';

beforeEach(() => {
    Etiqueta.findOne = () => ({ lean: async () => ({ valor: ['AAA', 'BBB'] }) });
    alpaca.obtenerSpot = async (lista) => Object.fromEntries([lista].flat().map((t) => [t, PRECIOS[t] ?? null]));
    alpaca.obtenerBars = async ({ symbols }) => Object.fromEntries([symbols].flat().map((t) => [t, barras(PRECIOS[t] ?? 100)]));
    alpaca.obtenerCuenta = async () => ({ options_buying_power: poder });
    alpaca.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    alpaca.obtenerNoticias = async () => [];
    reiniciarUniverso();
    alpacaUniverso.obtenerActivosConOpciones = async () => [];
    alpacaUniverso.obtenerVolumenes = async () => ({});
});

test('cuenta con $700: el Wheel SÍ recomienda (antes salía vacío) y avisa que el colateral no cabe', async () => {
    poder = '700';
    const r = await obtenerRecomendaciones({ refrescar: true });
    assert.equal(r.poder_compra, 700);
    assert.ok(r.wheel.empresas.length >= 1, 'con poco dinero igual hay recomendaciones');
    for (const e of r.wheel.empresas) {
        assert.ok(e.capital_requerido > 700);
        assert.equal(e.cabe_en_poder_compra, false);
        assert.match(e.aviso_capital, /poder de compra/);
    }
    assert.ok(!r.wheel.descartadas.some((d) => /poder de compra/.test(d.motivo ?? '')), 'ya no se descarta por capital');
    assert.match(r.criterio_capital, /no dependen del dinero/);
});

test('cuenta con $300,000: mismas empresas que con $700, y sí caben', async () => {
    poder = '300000';
    const r = await obtenerRecomendaciones({ refrescar: true });
    assert.ok(r.wheel.empresas.length >= 1);
    for (const e of r.wheel.empresas) {
        assert.equal(e.cabe_en_poder_compra, true);
        assert.equal(e.aviso_capital, undefined);
    }
});

test('modo EMPRESA también avisa sin descartar', async () => {
    poder = '700';
    const r = await obtenerRecomendaciones({ ticker: 'AAA', estrategia: 'wheel', refrescar: true });
    assert.deepEqual(r.resumen.aptas, ['wheel']);
    assert.equal(r.estrategias_aptas[0].detalle[0].cabe_en_poder_compra, false);
});

test('capitalRequerido / anotarCapital: Wheel colateral, PMCC y Gamma débito, Ratio sin dato', () => {
    assert.equal(capitalRequerido({ colateral: 9380 }), 9380);
    assert.equal(capitalRequerido({ contrato: { debito_por_contrato: 1500 } }), 1500);
    assert.equal(capitalRequerido({ ticker: 'X', variante: 'RATIO' }), null);
    const r = anotarCapital({ empresas: [{ colateral: 500 }, { colateral: 5000 }, { variante: 'RATIO' }], por_variante: { RATIO: [{ variante: 'RATIO' }] } }, 1000);
    assert.deepEqual(r.empresas.map((e) => e.cabe_en_poder_compra), [true, false, null]);
    assert.equal(r.por_variante.RATIO[0].cabe_en_poder_compra, null);
    // Sin poder de compra (no se pudo leer la cuenta): no se sabe
    assert.equal(anotarCapital({ empresas: [{ colateral: 5000 }] }, null).empresas[0].cabe_en_poder_compra, null);
});
