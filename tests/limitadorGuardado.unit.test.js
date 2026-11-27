// Cuánto se guardan las respuestas de Alpaca (src/api/v2/services/brokers/alpacaLimitador.js → duracionGuardado):
// con el mercado cerrado nada cambia (15 min); abierto, velas diarias y noticias 5 min, precios y cadenas 20 s.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    crearLimitador, duracionGuardado, mercadoAbiertoNY, GUARDAR_CERRADO_MS, GUARDAR_LENTO_MS, GUARDAR_RAPIDO_MS,
} from '../src/api/v2/services/brokers/alpacaLimitador.js';

// Martes 1-dic-2026: 15:00 UTC = 10:00 Nueva York (abierto); 23:30 UTC = 18:30 (cerrado). Sábado 28-nov cerrado.
const ABIERTO = new Date('2026-12-01T15:00:00Z');
const CERRADO = new Date('2026-12-01T23:30:00Z');
const SABADO = new Date('2026-11-28T16:00:00Z');
const D = 'https://data.alpaca.markets';

test('mercadoAbiertoNY: horario de Nueva York y fin de semana', () => {
    assert.equal(mercadoAbiertoNY(ABIERTO), true);
    assert.equal(mercadoAbiertoNY(CERRADO), false);
    assert.equal(mercadoAbiertoNY(SABADO), false);
});

test('duracionGuardado: cerrado 15 min para todo; abierto 5 min lo lento y 20 s los precios', () => {
    assert.equal(duracionGuardado(`${D}/v1beta1/options/snapshots/AAPL`, CERRADO), GUARDAR_CERRADO_MS);
    assert.equal(duracionGuardado(`${D}/v2/stocks/snapshots?symbols=AAPL`, SABADO), GUARDAR_CERRADO_MS);
    assert.equal(duracionGuardado(`${D}/v2/stocks/bars?symbols=AAPL&timeframe=1Day`, ABIERTO), GUARDAR_LENTO_MS);
    assert.equal(duracionGuardado(`${D}/v1beta1/news?symbols=AAPL`, ABIERTO), GUARDAR_LENTO_MS);
    assert.equal(duracionGuardado(`${D}/v1beta1/options/snapshots/AAPL?feed=indicative`, ABIERTO), GUARDAR_RAPIDO_MS);
    assert.equal(duracionGuardado(`${D}/v2/stocks/snapshots?symbols=AAPL`, ABIERTO), GUARDAR_RAPIDO_MS);
    // Velas de minutos sí cambian: como precio
    assert.equal(duracionGuardado(`${D}/v2/stocks/bars?symbols=AAPL&timeframe=5Min`, ABIERTO), GUARDAR_RAPIDO_MS);
});

test('limitador con cacheMs como función: guarda cada URL el tiempo que le toca', async () => {
    let t = 1_000_000;
    let n = 0;
    const l = crearLimitador({
        fetchFn: async () => { n += 1; return new Response('{}', { status: 200 }); },
        reloj: () => t, dormir: async () => {},
        cacheMs: (url) => (url.includes('lento') ? 300000 : 20000),
    });
    await l.pedir('http://x/lento', {}, { guardar: true });
    await l.pedir('http://x/rapido', {}, { guardar: true });
    t += 60000; // 1 minuto después
    await l.pedir('http://x/lento', {}, { guardar: true }); // sigue guardada (5 min)
    await l.pedir('http://x/rapido', {}, { guardar: true }); // venció (20 s) → se pide otra vez
    assert.equal(n, 3);
});
