// Pruebas de GET /mercado/barras (services/mercado.service.js) sin red: fetch se reemplaza por un stub que responde
// como Alpaca. Revisan la temporalidad intradía (?timeframe=5Min…), sus validaciones y el máximo de velas diarias.
// Correr con: npm run test:unit
import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import config from '../src/config/config.js';
import { obtenerBarras, DIAS_MAX } from '../src/api/v2/services/mercado.service.js';

const fetchOriginal = globalThis.fetch;
let pedidas;
const responder = (bars) => {
    globalThis.fetch = async (url) => {
        pedidas.push(String(url));
        return new Response(JSON.stringify({ bars, next_page_token: null }), { status: 200 });
    };
};
const vela = (t, c) => ({ t, o: c, h: c + 1, l: c - 1, c, v: 1000 });

beforeEach(() => {
    pedidas = [];
    config.ALPACA_KEY_ID = 'PK_PRUEBA';
    config.ALPACA_SECRET_KEY = 'SECRETO_PRUEBA';
});
after(() => { globalThis.fetch = fetchOriginal; });

test('barras intradía: pide timeframe=5Min con ventana exacta (fin = ahora − 15 min) y marca intradia', async () => {
    const ahora = new Date('2026-11-19T18:00:00Z');
    responder({ AAPL: [vela('2026-11-19T17:40:00Z', 101), vela('2026-11-19T17:35:00Z', 100)] });
    const r = await obtenerBarras({ ticker: 'aapl', timeframe: '5Min' }, ahora);
    const url = new URL(pedidas[0]);
    assert.equal(url.searchParams.get('timeframe'), '5Min');
    assert.equal(url.searchParams.get('end'), '2026-11-19T17:45:00.000Z');
    assert.equal(url.searchParams.get('start'), '2026-11-12T18:00:00.000Z'); // 7 días de calendario atrás
    assert.equal(r.intradia, true);
    assert.equal(r.timeframe, '5Min');
    assert.equal(r.temporalidad, '5 minutos');
    // ordenadas de la más vieja a la más nueva, con hora
    assert.deepEqual(r.barras.map((b) => b.t), ['2026-11-19T17:35:00Z', '2026-11-19T17:40:00Z']);
});

test('barras intradía: limite recorta a las velas más recientes y se valida', async () => {
    const lista = Array.from({ length: 30 }, (_, i) => vela(`2026-11-19T15:${String(i).padStart(2, '0')}:00Z`, 100 + i));
    responder({ TSLA: lista });
    const r = await obtenerBarras({ ticker: 'TSLA', timeframe: '1Hour', limite: '10' }, new Date('2026-11-19T18:00:00Z'));
    assert.equal(r.total, 10);
    assert.equal(r.barras[9].c, 129);
    await assert.rejects(obtenerBarras({ ticker: 'TSLA', timeframe: '5Min', limite: '5' }), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerBarras({ ticker: 'TSLA', timeframe: '5Min', limite: '1001' }), (e) => e.output.statusCode === 400);
});

test('timeframe desconocido → 400 sin llamar al broker', async () => {
    responder({});
    await assert.rejects(obtenerBarras({ ticker: 'AAPL', timeframe: '2Min' }), (e) => e.output.statusCode === 400 && /timeframe/.test(e.message));
    assert.equal(pedidas.length, 0);
});

test('sin velas intradía → 404 con el motivo (no se inventan datos)', async () => {
    responder({});
    await assert.rejects(obtenerBarras({ ticker: 'AAPL', timeframe: '30Min' }), (e) => e.output.statusCode === 404);
});

test('diarias: sin timeframe siguen siendo 1Day y aceptan hasta DIAS_MAX días', async () => {
    responder({ WMT: [vela('2026-11-18T05:00:00Z', 90)] });
    const r = await obtenerBarras({ ticker: 'WMT', dias: String(DIAS_MAX) });
    assert.equal(new URL(pedidas[0]).searchParams.get('timeframe'), '1Day');
    assert.equal(r.intradia, false);
    await assert.rejects(obtenerBarras({ ticker: 'WMT', dias: String(DIAS_MAX + 1) }), (e) => e.output.statusCode === 400);
});
