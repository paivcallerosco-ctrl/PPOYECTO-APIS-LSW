// Pruebas unitarias del core de indicadores técnicos (quant/indicadores.js) y de GET /indicadores.
// Los valores de referencia se calcularon aparte con pandas (Python) sobre la MISMA serie, con las fórmulas
// estándar (RSI y ADX de Wilder, EMA, MACD 12/26/9, Bollinger con desviación poblacional).
// No llaman a Alpaca. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { rsi, macd, atr } from '../src/api/v2/quant/indicadores.js';
import { adx, bollinger, fuerzaADX } from '../src/api/v2/quant/tecnico.js';
import { serieEMA } from '../src/api/v2/quant/matematica.js';
import { analizarTecnico, efectoTecnicoEnEstrategia } from '../src/api/v2/quant/resumenTecnico.js';
import { obtenerIndicadores } from '../src/api/v2/services/indicadores.service.js';
import { recomendarWheel } from '../src/api/v2/services/wheelRecomendar.service.js';
import { obtenerRecomendaciones } from '../src/api/v2/services/recomendaciones.service.js';

// Serie determinística de 300 barras (generador LCG con semilla fija: siempre la misma)
const barrasPrueba = (n = 300) => {
    let s = 12345;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const out = [];
    let c = 100;
    for (let i = 0; i < n; i++) {
        c *= 1 + (rnd() - 0.48) * 0.04;
        const h = c * (1 + rnd() * 0.015);
        const l = c * (1 - rnd() * 0.015);
        out.push({ o: c, h, l, c, v: 1e6 });
    }
    return out;
};
// Serie que sube (o baja) un % fijo cada día
const tendencia = (n, paso) => Array.from({ length: n }, (_, i) => {
    const c = 100 * (1 + paso) ** i;
    return { o: c, h: c * 1.005, l: c * 0.995, c, v: 1e6 };
});
const cerca = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const B = barrasPrueba();
const C = B.map((b) => b.c);

test('RSI14, EMA20, MACD 12/26/9, Bollinger 20/2 y ADX14 coinciden con la referencia de pandas', () => {
    cerca(rsi(C, 14), 48.3664);
    cerca(serieEMA(C, 20).at(-1), 160.2578);
    const m = macd(C);
    cerca(m.linea, 0.9533);
    cerca(m.senal, 0.8418);
    const bb = bollinger(C);
    cerca(bb.superior, 164.1576);
    cerca(bb.inferior, 154.8586);
    const a = adx(B);
    cerca(a.adx, 10.3469);
    cerca(a.di_mas, 29.5952);
    cerca(a.di_menos, 28.5544);
});

test('ATR14 (Wilder) coincide con la referencia de pandas y no depende de otro core', () => {
    cerca(atr(B, 14), 3.0569);
    assert.equal(atr(B.slice(0, 10), 14), null);
});

test('serie que solo sube: RSI 100, +DI > −DI, ADX fuerte y sesgo ALCISTA', () => {
    const t = analizarTecnico(tendencia(120, 0.01));
    assert.equal(t.indicadores.rsi14.valor, 100);
    assert.equal(t.indicadores.rsi14.zona, 'SOBRECOMPRA');
    assert.ok(t.indicadores.adx14.di_mas > t.indicadores.adx14.di_menos);
    assert.ok(['FUERTE', 'MUY_FUERTE'].includes(t.fuerza_tendencia));
    assert.equal(t.sesgo, 'ALCISTA');
    assert.equal(t.degradado, false);
});

test('serie plana: RSI 50, Bollinger sin ancho y %B 0.5', () => {
    const plana = Array.from({ length: 60 }, () => ({ o: 50, h: 50, l: 50, c: 50, v: 1 }));
    assert.equal(rsi(plana.map((b) => b.c)), 50);
    const bb = bollinger(plana.map((b) => b.c));
    assert.equal(bb.ancho_relativo, 0);
    assert.equal(bb.porcentaje_b, 0.5);
});

test('pocos datos: marca degradado y dice qué indicadores faltan (no inventa valores)', () => {
    const t = analizarTecnico(tendencia(15, 0.01));
    assert.equal(t.degradado, true);
    assert.ok(t.faltantes.includes('MACD'));
    assert.ok(t.faltantes.includes('ADX'));
    assert.equal(t.indicadores.macd, null);
});

test('clasificación del ADX de la guía: <20, 20-25, 25-50, ≥50', () => {
    assert.equal(fuerzaADX(15), 'SIN_TENDENCIA');
    assert.equal(fuerzaADX(22), 'DEBIL');
    assert.equal(fuerzaADX(30), 'FUERTE');
    assert.equal(fuerzaADX(55), 'MUY_FUERTE');
});

test('efecto: tendencia bajista fuerte descarta el Wheel y baja el PMCC; sin fuerza no hace nada', () => {
    const bajista = analizarTecnico(tendencia(120, -0.01));
    assert.equal(bajista.sesgo, 'BAJISTA');
    assert.equal(efectoTecnicoEnEstrategia(bajista, 'wheel').accion, 'DESCARTAR');
    assert.equal(efectoTecnicoEnEstrategia(bajista, 'pmcc').accion, 'BAJAR');
    assert.equal(efectoTecnicoEnEstrategia(bajista, 'gamma_scalping').accion, 'NINGUNA');
    assert.equal(efectoTecnicoEnEstrategia(analizarTecnico(B), 'wheel').accion, 'NINGUNA'); // ADX 10: sin tendencia
});

test('GET /indicadores: falta ticker → 400; sin barras → 404; con barras regresa el análisis', async () => {
    await assert.rejects(obtenerIndicadores({}), (e) => e.output.statusCode === 400);

    alpaca.obtenerBars = async () => ({});
    await assert.rejects(obtenerIndicadores({ ticker: 'ZZZZ' }), (e) => e.output.statusCode === 404);

    alpaca.obtenerBars = async () => ({ NVDA: B });
    const r = await obtenerIndicadores({ ticker: 'nvda' });
    assert.equal(r.ticker, 'NVDA');
    cerca(r.indicadores.rsi14.valor, 48.37);
    assert.ok(r.evidencia.length >= 4);
    assert.ok(r.efecto_por_estrategia.wheel);
});

test('recomendarWheel descarta la empresa con tendencia bajista fuerte', async () => {
    const venc = new Date(Date.now() + 35 * 864e5).toISOString().slice(2, 10).replace(/-/g, '');
    alpaca.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    const plana = Array.from({ length: 70 }, (_, i) => {
        const c = 100 * (1 + (i % 2 ? 0.01 : -0.01));
        return { o: c, h: c * 1.01, l: c * 0.99, c, v: 1e6 };
    });
    const cae = tendencia(70, -0.004);
    const r = await recomendarWheel({
        universo: ['CAE', 'PLANA'],
        spots: { CAE: 100, PLANA: 100 },
        barras: { CAE: cae, PLANA: plana },
        poder_compra: 20000,
        noticias: null,
        tecnico: { CAE: analizarTecnico(cae), PLANA: analizarTecnico(plana) },
    });
    assert.deepEqual(r.empresas.map((e) => e.ticker), ['PLANA']);
    assert.ok(r.descartadas.some((d) => d.ticker === 'CAE' && d.motivo.includes('bajista')));
    assert.equal(r.empresas[0].tecnico.efecto, 'NINGUNA');
});

test('modo EMPRESA de /recomendaciones trae el bloque técnico y el efecto técnico por estrategia', async () => {
    const cae = tendencia(70, -0.004);
    alpaca.obtenerSpot = async () => ({ CAE: cae.at(-1).c });
    alpaca.obtenerBars = async () => ({ CAE: cae });
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    alpaca.obtenerNoticias = async () => [];
    alpaca.obtenerCadena = async () => ({ snapshots: {} });
    const r = await obtenerRecomendaciones({ ticker: 'CAE', estrategia: 'wheel', refrescar: true });
    assert.equal(r.tecnico.sesgo, 'BAJISTA');
    const wheel = r.estrategias_no_aptas.find((n) => n.estrategia === 'wheel');
    assert.equal(wheel.tecnico.accion, 'DESCARTAR');
    assert.ok(wheel.motivos.some((m) => m.includes('bajista')));
});
test('core técnico: evidencia identifica cierre de la barra y su fecha, no el spot', () => {
    const serie = tendencia(70, 0.003).map((b, i) => ({ ...b, t: new Date(Date.UTC(2026, 9, 1) + i * 86400000).toISOString() }));
    const t = analizarTecnico(serie);
    assert.equal(t.precio, Number(serie.at(-1).c.toFixed(2)));
    assert.equal(t.fecha_ultima_barra, serie.at(-1).t);
    assert.match(t.evidencia[0], /^Cierre de la última barra diaria/);
});
