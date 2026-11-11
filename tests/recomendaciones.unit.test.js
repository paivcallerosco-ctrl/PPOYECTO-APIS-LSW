// Pruebas unitarias de los 3 modos de GET /recomendaciones (LIBRE, ESTRATEGIA y EMPRESA).
// No llaman a Alpaca ni a MongoDB: los datos se reemplazan por valores fijos. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Etiqueta from '../src/api/v1/models/Etiqueta.js';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import { obtenerRecomendaciones } from '../src/api/v1/services/recomendaciones.service.js';

const PRECIOS = { AAA: 100, BBB: 100 };
const barras = (s) => Array.from({ length: 70 }, (_, i) => {
    const c = s * (1 + (i % 2 ? 0.01 : -0.01));
    return { c, h: c * 1.01, l: c * 0.99, o: c, v: 1_000_000 };
});
// Vencimiento a 35 días en formato OCC (AAMMDD)
const venc = new Date(Date.now() + 35 * 864e5).toISOString().slice(2, 10).replace(/-/g, '');

let noticias;

beforeEach(() => {
    Etiqueta.findOne = () => ({ lean: async () => ({ valor: ['AAA', 'BBB'] }) });
    alpaca.obtenerSpot = async (lista) => Object.fromEntries([lista].flat().map((t) => [t, PRECIOS[t] ?? null]));
    alpaca.obtenerBars = async ({ symbols }) => Object.fromEntries([symbols].flat().map((t) => [t, barras(PRECIOS[t] ?? 100)]));
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    // Un put de delta −0.30 a 35 días: el Wheel lo acepta; las demás estrategias lo descartan por falta de datos
    alpaca.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    noticias = [];
    alpaca.obtenerNoticias = async () => noticias;
});

test('LIBRE: sin parámetros trae las 4 estrategias', async () => {
    const r = await obtenerRecomendaciones({ refrescar: true });
    assert.equal(r.modo, 'LIBRE');
    for (const e of ['pmcc', 'gamma_scalping', 'wheel', 'ratio_backspread']) assert.ok(r[e], `falta ${e}`);
    assert.ok(r.wheel.empresas.length >= 1);
});

test('ESTRATEGIA: ?estrategia=wheel trae solo el Wheel; acepta alias (gamma → gamma_scalping)', async () => {
    const r = await obtenerRecomendaciones({ estrategia: 'wheel' });
    assert.equal(r.modo, 'ESTRATEGIA');
    assert.equal(r.estrategia, 'wheel');
    assert.ok(r.wheel);
    assert.equal(r.pmcc, undefined);
    assert.equal(r.gamma_scalping, undefined);
    assert.ok(Array.isArray(r.noticias_relevantes));

    const g = await obtenerRecomendaciones({ estrategia: 'Gamma' });
    assert.equal(g.estrategia, 'gamma_scalping');
    assert.ok(g.gamma_scalping);
});

test('estrategia o ticker inválidos → 400', async () => {
    await assert.rejects(obtenerRecomendaciones({ estrategia: 'iron_condor' }), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerRecomendaciones({ ticker: '123$' }), (e) => e.output.statusCode === 400);
});

test('EMPRESA: ?ticker=AAA dice qué estrategias le quedan y por qué las demás no', async () => {
    const r = await obtenerRecomendaciones({ ticker: 'aaa', refrescar: true });
    assert.equal(r.modo, 'EMPRESA');
    assert.equal(r.ticker, 'AAA');
    assert.equal(r.precio, 100);

    const wheel = r.estrategias_aptas.find((a) => a.estrategia === 'wheel');
    assert.ok(wheel, 'el Wheel debe quedar apto');
    assert.equal(wheel.detalle[0].ticker, 'AAA');
    assert.equal(wheel.detalle[0].puntaje, undefined); // con una sola empresa el puntaje no aplica
    assert.equal(wheel.detalle[0].body_para_guardar.tipo_operacion, 'CASH_SECURED_PUT');

    // Las 4 estrategias aparecen: aptas o no aptas con al menos un motivo
    assert.equal(r.estrategias_aptas.length + r.estrategias_no_aptas.length, 4);
    for (const n of r.estrategias_no_aptas) assert.ok(n.motivos.length >= 1, `${n.estrategia} sin motivo`);
});

test('EMPRESA + estrategia: evalúa solo esa estrategia', async () => {
    const r = await obtenerRecomendaciones({ ticker: 'BBB', estrategia: 'wheel', refrescar: true });
    assert.equal(r.estrategias_aptas.length + r.estrategias_no_aptas.length, 1);
    assert.deepEqual(r.resumen.aptas, ['wheel']);
});

test('EMPRESA con noticias fuertes: el Wheel pasa a no apta y Gamma sube en el efecto', async () => {
    noticias = [{ titular: 'AAA CEO steps down', resumen: '', fecha: new Date().toISOString(), tickers: ['AAA'] }];
    const r = await obtenerRecomendaciones({ ticker: 'AAA', refrescar: true });
    assert.equal(r.noticias.nivel, 'ALTO');
    const wheel = r.estrategias_no_aptas.find((n) => n.estrategia === 'wheel');
    assert.ok(wheel && wheel.motivos.some((m) => m.includes('DIRECTIVOS')));
    const gamma = [...r.estrategias_aptas, ...r.estrategias_no_aptas].find((x) => x.estrategia === 'gamma_scalping');
    assert.equal(gamma.noticias.accion, 'SUBIR');
});

test('EMPRESA: si ratio/backspread se descarta como BACKSPREAD, el efecto de noticias es el del backspread (SUBIR)', async () => {
    noticias = [{ titular: 'BBB CEO steps down', resumen: '', fecha: new Date().toISOString(), tickers: ['BBB'] }];
    // Barras con la volatilidad reciente (HV5) más alta que la de 20 días → candidata BACKSPREAD
    alpaca.obtenerBars = async ({ symbols }) => Object.fromEntries([symbols].flat().map((t) => [t,
        Array.from({ length: 70 }, (_, i) => {
            const salto = i >= 64 ? 0.06 : 0.01;
            const c = 100 * (1 + (i % 2 ? salto : -salto));
            return { c, h: c * 1.01, l: c * 0.99, o: c, v: 1_000_000 };
        })]));
    const r = await obtenerRecomendaciones({ ticker: 'BBB', estrategia: 'ratio', refrescar: true });
    const ratio = [...r.estrategias_aptas, ...r.estrategias_no_aptas][0];
    assert.ok(ratio.motivos?.[0]?.startsWith('BACKSPREAD') || ratio.detalle?.[0]?.variante === 'BACKSPREAD', JSON.stringify(ratio));
    assert.equal(ratio.noticias.accion, 'SUBIR');
});

test('EMPRESA: la segunda consulta sale de memoria; un ticker sin precio → 404', async () => {
    await obtenerRecomendaciones({ ticker: 'BBB', refrescar: true });
    const segunda = await obtenerRecomendaciones({ ticker: 'BBB' });
    assert.equal(segunda.desde_memoria, true);

    await assert.rejects(obtenerRecomendaciones({ ticker: 'ZZZZ', refrescar: true }), (e) => e.output.statusCode === 404);
});