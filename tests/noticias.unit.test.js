// Pruebas unitarias de noticias: clasificación, nivel por empresa y efecto en cada estrategia.
// No llaman a Alpaca: las noticias se arman a mano. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import {
    clasificarNoticia, resumirEmpresa, agruparPorTicker, efectoEnEstrategia, obtenerNoticias,
} from '../src/api/v1/services/noticias.service.js';
import { recomendarWheel } from '../src/api/v1/services/wheelRecomendar.service.js';

const AHORA = Date.parse('2026-11-10T18:00:00Z');
const haceHoras = (h) => new Date(AHORA - h * 60 * 60 * 1000).toISOString();
const noticia = (titular, horas = 2, tickers = ['NVDA']) => ({ titular, resumen: '', fecha: haceHoras(horas), tickers });

test('clasifica una noticia del CEO como DIRECTIVOS (peso 3)', () => {
    const c = clasificarNoticia(noticia('Nvidia CEO Jensen Huang faces questions over relationship'));
    assert.ok(c.eventos.includes('DIRECTIVOS'));
    assert.equal(c.peso, 3);
});

test('clasifica resultados positivos y una demanda negativa', () => {
    const r = clasificarNoticia(noticia('Apple beats Q3 earnings estimates, revenue surges'));
    assert.ok(r.eventos.includes('RESULTADOS'));
    assert.equal(r.tono, 1);
    const l = clasificarNoticia(noticia('Tesla sued by regulators, shares tumble'));
    assert.ok(l.eventos.includes('LEGAL'));
    assert.equal(l.tono, -1);
});

test('un evento fuerte en las últimas 24 h deja la empresa en nivel ALTO', () => {
    const r = resumirEmpresa([noticia('Nvidia CEO steps down', 3)], AHORA);
    assert.equal(r.nivel, 'ALTO');
    assert.deepEqual(r.eventos, ['DIRECTIVOS']);
});

test('sin noticias → SIN_NOTICIAS; una nota menor vieja → BAJO', () => {
    assert.equal(resumirEmpresa([], AHORA).nivel, 'SIN_NOTICIAS');
    assert.equal(resumirEmpresa([noticia('Analyst raises price target on MSFT', 50, ['MSFT'])], AHORA).nivel, 'BAJO');
});

test('agruparPorTicker reparte una noticia que menciona dos empresas', () => {
    const g = agruparPorTicker([noticia('Nvidia and Microsoft announce acquisition', 1, ['NVDA', 'MSFT'])], ['NVDA', 'MSFT', 'AAPL'], AHORA);
    assert.equal(g.NVDA.nivel, 'ALTO');
    assert.equal(g.MSFT.nivel, 'ALTO');
    assert.equal(g.AAPL.nivel, 'SIN_NOTICIAS');
});

test('efecto: noticias ALTAS descartan Wheel y Ratio, bajan PMCC y suben Gamma/Backspread', () => {
    const alto = { nivel: 'ALTO', eventos: ['DIRECTIVOS'], tono: 'NEUTRO' };
    assert.equal(efectoEnEstrategia(alto, 'wheel').accion, 'DESCARTAR');
    assert.equal(efectoEnEstrategia(alto, 'ratio').accion, 'DESCARTAR');
    assert.equal(efectoEnEstrategia(alto, 'pmcc').accion, 'BAJAR');
    assert.equal(efectoEnEstrategia(alto, 'gamma_scalping').accion, 'SUBIR');
    assert.equal(efectoEnEstrategia(alto, 'backspread').accion, 'SUBIR');
});

test('efecto: MEDIO negativo descarta el Wheel; sin noticias baja Gamma', () => {
    assert.equal(efectoEnEstrategia({ nivel: 'MEDIO', eventos: [], tono: 'NEGATIVO' }, 'wheel').accion, 'DESCARTAR');
    assert.equal(efectoEnEstrategia({ nivel: 'MEDIO', eventos: [], tono: 'POSITIVO' }, 'wheel').accion, 'BAJAR');
    assert.equal(efectoEnEstrategia({ nivel: 'SIN_NOTICIAS' }, 'gamma_scalping').accion, 'BAJAR');
    assert.equal(efectoEnEstrategia({ nivel: 'SIN_NOTICIAS' }, 'wheel').accion, 'NINGUNA');
});

test('GET /noticias: falta ticker → 400', async () => {
    await assert.rejects(obtenerNoticias({}), (e) => e.output.statusCode === 400);
    await assert.rejects(obtenerNoticias({ ticker: 'NVDA', horas: 0 }), (e) => e.output.statusCode === 400);
});

test('GET /noticias: regresa el resumen y el efecto por estrategia', async () => {
    alpaca.obtenerNoticias = async () => [
        { titular: 'Nvidia CEO under scrutiny', resumen: '', fecha: new Date().toISOString(), tickers: ['NVDA'] },
    ];
    const r = await obtenerNoticias({ ticker: 'nvda' });
    assert.equal(r.ticker, 'NVDA');
    assert.equal(r.resumen.nivel, 'ALTO');
    assert.equal(r.efecto_por_estrategia.wheel.accion, 'DESCARTAR');
    assert.equal(r.noticias.length, 1);
});

test('recomendarWheel descarta la empresa con noticias fuertes y conserva la tranquila', async () => {
    const barras = (s) => Array.from({ length: 30 }, (_, i) => ({ c: s * (1 + (i % 2 ? 0.01 : -0.01)) }));
    const venc = new Date(Date.now() + 35 * 864e5).toISOString().slice(0, 10).replace(/-/g, '').slice(2);
    alpaca.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    const r = await recomendarWheel({
        universo: ['NVDA', 'AAA'],
        spots: { NVDA: 100, AAA: 100 },
        barras: { NVDA: barras(100), AAA: barras(100) },
        poder_compra: 20000,
        noticias: {
            NVDA: { nivel: 'ALTO', eventos: ['DIRECTIVOS'], tono: 'NEUTRO', titulares: [{ titular: 'Nvidia CEO news' }] },
            AAA: { nivel: 'SIN_NOTICIAS', eventos: [], tono: 'NEUTRO', titulares: [] },
        },
    });
    assert.deepEqual(r.empresas.map((e) => e.ticker), ['AAA']);
    assert.equal(r.empresas[0].noticias.nivel, 'SIN_NOTICIAS');
    assert.ok(r.descartadas.some((d) => d.ticker === 'NVDA' && d.motivo.includes('DIRECTIVOS')));
});

test('tono: "raises questions" y "affair" son negativos, no positivos (titular real de NVDA)', () => {
    const c = clasificarNoticia(noticia('Did Jensen Huang Mislead the Board? Gary Black Raises Questions As Nvidia CEO Returns to Business As Usual Amid Affair Fallout'));
    assert.equal(c.tono, -1);
    assert.ok(c.eventos.includes('DIRECTIVOS'));
    assert.equal(clasificarNoticia(noticia('Apple raises dividend and guidance')).tono, 1);
});