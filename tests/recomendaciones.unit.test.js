// Pruebas unitarias de los 3 modos de GET /recomendaciones (LIBRE, ESTRATEGIA y EMPRESA).
// No llaman a Alpaca ni a MongoDB: los datos se reemplazan por valores fijos. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Etiqueta from '../src/api/v2/models/Etiqueta.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as webull from '../src/api/v2/services/brokers/webull.adapter.js';
import { conContexto } from '../src/middlewares/contexto.middleware.js';
import { obtenerRecomendaciones } from '../src/api/v2/services/recomendaciones.service.js';
import { recomendarRatio } from '../src/api/v2/services/ratioRecomendar.service.js';
import * as alpacaUniverso from '../src/api/v2/services/brokers/alpaca.universo.js';
import { reiniciarUniverso } from '../src/api/v2/services/universo.service.js';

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
    // Universo automático: Alpaca no regresa nada útil → se usa la lista guardada (AAA y BBB del Etiqueta.findOne de arriba)
    reiniciarUniverso();
    alpacaUniverso.obtenerActivosConOpciones = async () => [];
    alpacaUniverso.obtenerVolumenes = async () => ({});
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
// Webull es el broker de operaciones, pero los recomendadores consultan noticias exclusivamente en Alpaca.
// Se sustituyen los dos adaptadores para probar el flujo sin llaves ni conexión a los brokers.
test('Webull + Alpaca: las noticias de Alpaca afectan al Wheel y se declara la fuente real', async () => {
    let llamadasNoticiasAlpaca = 0;
    let llamadasNoticiasWebull = 0;
    let llamadasCuentaWebull = 0;
    alpaca.obtenerNoticias = async () => {
        llamadasNoticiasAlpaca++;
        return [{ titular: 'AAA CEO steps down', resumen: '', fuente: 'Benzinga', fecha: new Date().toISOString(), tickers: ['AAA'] }];
    };
    webull.obtenerNoticias = async () => { llamadasNoticiasWebull++; throw new Error('No se debe pedir noticias a Webull'); };
    webull.obtenerSpot = async () => ({ AAA: 100 });
    webull.obtenerBars = async () => ({ AAA: barras(100) });
    webull.obtenerCuenta = async () => { llamadasCuentaWebull++; return { options_buying_power: '20000' }; };
    webull.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });

    const r = await conContexto({ broker: 'webull' }, () => obtenerRecomendaciones({ ticker: 'AAA', estrategia: 'wheel', refrescar: true }));
    assert.equal(r.broker, 'webull');
    assert.equal(r.fuente_noticias, 'alpaca');
    assert.match(r.fuente_datos.noticias, /Alpaca.*fuente original/);
    assert.equal(llamadasNoticiasAlpaca, 1);
    assert.equal(llamadasNoticiasWebull, 0);
    assert.equal(llamadasCuentaWebull, 1);
    assert.equal(r.noticias.nivel, 'ALTO');
    assert.ok(r.estrategias_no_aptas.some((n) => n.estrategia === 'wheel' && n.noticias.accion === 'DESCARTAR'));
});

test('Webull: LIBRE y ESTRATEGIA identifican también la procedencia de noticias', async () => {
    alpaca.obtenerNoticias = async () => [];
    webull.obtenerNoticias = async () => { throw new Error('No se debe pedir noticias a Webull'); };
    webull.obtenerSpot = async (lista) => Object.fromEntries(lista.map((t) => [t, 100]));
    webull.obtenerBars = async ({ symbols }) => Object.fromEntries(symbols.map((t) => [t, barras(100)]));
    webull.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    webull.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    const libre = await conContexto({ broker: 'webull' }, () => obtenerRecomendaciones({ refrescar: true }));
    assert.equal(libre.modo, 'LIBRE');
    assert.equal(libre.broker, 'webull');
    assert.equal(libre.fuente_noticias, 'alpaca');
    assert.match(libre.fuente_datos.noticias, /Alpaca/);

    const estrategia = await conContexto({ broker: 'webull' }, () => obtenerRecomendaciones({ estrategia: 'wheel' }));
    assert.equal(estrategia.modo, 'ESTRATEGIA');
    assert.equal(estrategia.broker, 'webull');
    assert.equal(estrategia.fuente_noticias, 'alpaca');
});

test('Webull: si fallan las noticias de Alpaca, no se atribuyen noticias a Webull', async () => {
    alpaca.obtenerNoticias = async () => { throw new Error('Proveedor de noticias no disponible'); };
    webull.obtenerNoticias = async () => { throw new Error('Webull no debe usarse como respaldo de noticias'); };
    webull.obtenerSpot = async () => ({ AAA: 100 });
    webull.obtenerBars = async () => ({ AAA: barras(100) });
    webull.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    webull.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${venc}P00095000`]: { latestQuote: { bp: 1.2, ap: 1.3 }, greeks: { delta: -0.3 } } },
    });
    const r = await conContexto({ broker: 'webull' }, () => obtenerRecomendaciones({ ticker: 'AAA', estrategia: 'wheel', refrescar: true }));
    assert.equal(r.broker, 'webull');
    assert.equal(r.fuente_noticias, null);
    assert.equal(r.noticias, null);
    assert.match(r.fuente_datos.noticias, /No disponibles/);
});


test('RATIO: noticias fuertes lo descartan de LIBRE/EMPRESA; sin noticias sí puede ser apto', async () => {
    const bar = Array.from({ length: 70 }, (_, i) => {
        // HV5 cae frente a HV20: candidata RATIO (vende volatilidad)
        const salto = i >= 64 ? 0.005 : 0.02;
        const c = 100 * (1 + (i % 2 ? salto : -salto));
        return { c, h: c * 1.01, l: c * 0.99, o: c, v: 1_000_000 };
    });
    alpaca.obtenerBars = async () => ({ AAA: bar });
    alpaca.obtenerSpot = async () => ({ AAA: 100 });
    alpaca.obtenerCadena = async () => ({
        snapshots: { [`AAA${venc}C00100000`]: {
            impliedVolatility: 0.90,
            latestQuote: { bp: 8, ap: 8.5 },
            greeks: { delta: 0.5 },
        } },
    });
    const datos = { universo: ['AAA'], spots: { AAA: 100 }, barras: { AAA: bar }, broker: 'alpaca' };
    const sin = await recomendarRatio(datos);
    assert.equal(sin.empresas[0]?.variante, 'RATIO', JSON.stringify(sin.descartadas));

    const fuerte = { nivel: 'ALTO', eventos: ['DIRECTIVOS'], tono: 'NEUTRO' };
    const conNoticias = await recomendarRatio({ ...datos, noticias: { AAA: fuerte } });
    assert.equal(conNoticias.empresas.length, 0);
    assert.match(conNoticias.descartadas[0].razon, /^RATIO: Noticias fuertes/);

    noticias = [{ titular: 'AAA CEO steps down', resumen: '', fecha: new Date().toISOString(), tickers: ['AAA'] }];
    const empresa = await obtenerRecomendaciones({ ticker: 'AAA', estrategia: 'ratio', refrescar: true });
    assert.deepEqual(empresa.resumen.aptas, []);
    assert.deepEqual(empresa.resumen.no_aptas, ['ratio_backspread']);
    assert.equal(empresa.estrategias_no_aptas[0].noticias.accion, 'DESCARTAR');
    assert.match(empresa.estrategias_no_aptas[0].motivos[0], /^RATIO: Noticias fuertes/);
});

// Regresión del caso observado: el spot intradía NO coincide con el cierre de la vela diaria.
// Ambos endpoints deben usar 200 barras iguales y describir claramente de dónde sale cada precio.
test('Webull: spot 153.265 y cierre 156.14 se identifican sin mezclarlos; /indicadores usa las mismas 200 barras', async () => {
    const { obtenerIndicadores } = await import('../src/api/v2/services/indicadores.service.js');
    const ultima = '2026-11-17T00:00:00.000Z';
    const historial = Array.from({ length: 200 }, (_, i) => {
        const c = i === 199 ? 156.14 : 165 - i * 0.035 + (i % 2 ? 0.7 : -0.7);
        return { t: new Date(Date.parse(ultima) - (199 - i) * 86400000).toISOString(), o: c, h: c + 1, l: c - 1, c, v: 1_000_000 };
    });
    const limites = [];
    webull.obtenerSpot = async () => ({ AAA: 153.265 });
    webull.obtenerBars = async ({ symbols, limit }) => { limites.push(limit); return { [symbols[0]]: historial.slice(-limit) }; };
    webull.obtenerCuenta = async () => ({ options_buying_power: '20000' });
    webull.obtenerCadena = async () => ({ snapshots: {} });
    alpaca.obtenerNoticias = async () => [];
    const empresa = await conContexto({ broker: 'webull' }, () => obtenerRecomendaciones({ ticker: 'AAA', estrategia: 'wheel', refrescar: true }));
    const separado = await conContexto({ broker: 'webull' }, () => obtenerIndicadores({ ticker: 'AAA' }));
    assert.deepEqual(limites.slice(0, 2), [200, 200]);
    assert.equal(empresa.precio, 153.265);
    assert.equal(empresa.tecnico.cierre_ultima_barra, 156.14);
    assert.equal(empresa.tecnico.fecha_ultima_barra, ultima);
    assert.equal(empresa.tecnico.barras_usadas, 200);
    assert.equal(empresa.tecnico.comparacion_precios.cotizacion_spot, 153.265);
    assert.equal(empresa.tecnico.comparacion_precios.diferencia_spot_vs_cierre_pct, -1.84);
    assert.match(empresa.tecnico.evidencia[0], /^Cierre de la última barra diaria 156\.14 /);
    assert.match(empresa.tecnico.comparacion_precios.nota, /no el spot/);
    assert.equal(empresa.tecnico.indicadores.ema20, separado.indicadores.ema20);
    assert.equal(empresa.tecnico.indicadores.rsi14.valor, separado.indicadores.rsi14.valor);
    assert.equal(empresa.tecnico.indicadores.macd.histograma, separado.indicadores.macd.histograma);
    assert.equal(empresa.tecnico.indicadores.adx14.adx, separado.indicadores.adx14.adx);
    assert.equal(empresa.tecnico.indicadores.bollinger.media, separado.indicadores.bollinger.media);
    assert.equal(empresa.broker, 'webull');
    assert.equal(empresa.fuente_noticias, 'alpaca');
});
