// Recomendador de The Wheel: casos reales que lo dejaban VACÍO aunque hubiera cientos de candidatas.
//   1. Acciones con solo vencimientos MENSUALES: ninguno caía entre 30 y 45 días (ej. 26-nov: 18-dic = 22 d, 15-ene = 50 d).
//   2. Las 10 finalistas eran las más volátiles (empresas chicas con spreads de 30-80 %) y si fallaban las 10, no había más.
// Sin Alpaca: la cadena se reemplaza por una fija. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { recomendarWheel } from '../src/api/v2/services/wheelRecomendar.service.js';

// OCC del vencimiento a n días (AAMMDD)
const occFecha = (dias) => new Date(Date.now() + dias * 864e5).toISOString().slice(2, 10).replace(/-/g, '');
// 30 velas con volatilidad moderada; amp = tamaño del brinco diario, vol = acciones por día
const barras = (s, amp = 0.01, vol = 1_000_000) => Array.from({ length: 30 }, (_, i) => ({ c: s * (1 + (i % 2 ? amp : -amp)), v: vol }));
const put = (bid, ask, delta = -0.3) => ({ latestQuote: { bp: bid, ap: ask }, greeks: { delta } });

test('solo vencimientos a 22 y 50 días (mensuales): recomienda el más cercano y lo dice en el motivo', async () => {
    alpaca.obtenerCadena = async (t) => ({
        snapshots: {
            [`${t}${occFecha(22)}P00095000`]: put(1.0, 1.1),
            [`${t}${occFecha(50)}P00095000`]: put(2.0, 2.1),
        },
    });
    const r = await recomendarWheel({ universo: ['AAA'], spots: { AAA: 100 }, barras: { AAA: barras(100) }, poder_compra: null });
    assert.equal(r.empresas.length, 1, JSON.stringify(r.descartadas));
    assert.match(r.empresas[0].motivo, /no hay vencimiento entre 30 y 45 días/);
    assert.ok([22, 50].includes(r.empresas[0].dias_al_vencimiento) || Math.abs(r.empresas[0].dias_al_vencimiento - 35) <= 16);
});

test('con un vencimiento dentro de 30-45 días se prefiere ese', async () => {
    alpaca.obtenerCadena = async (t) => ({
        snapshots: {
            [`${t}${occFecha(22)}P00095000`]: put(1.0, 1.1, -0.30),
            [`${t}${occFecha(36)}P00095000`]: put(1.5, 1.6, -0.25),
        },
    });
    const r = await recomendarWheel({ universo: ['AAA'], spots: { AAA: 100 }, barras: { AAA: barras(100) }, poder_compra: null });
    assert.ok(Math.abs(r.empresas[0].dias_al_vencimiento - 36) <= 1, String(r.empresas[0].dias_al_vencimiento));
    assert.doesNotMatch(r.empresas[0].motivo, /no hay vencimiento/);
});

test('si las 10 primeras no tienen put negociable, sigue revisando y sí recomienda; el motivo dice la causa real', async () => {
    // 12 empresas MUY volátiles y con mucho volumen (quedan primero) pero con spreads de 60 %, + 6 con spreads de 5 %
    const chicas = Array.from({ length: 12 }, (_, i) => `CH${i}`);
    const grandes = Array.from({ length: 6 }, (_, i) => `GR${i}`);
    const universo = [...chicas, ...grandes];
    const spots = Object.fromEntries(universo.map((t) => [t, 100]));
    const bs = Object.fromEntries([
        ...chicas.map((t) => [t, barras(100, 0.02, 9_000_000)]),
        ...grandes.map((t) => [t, barras(100, 0.008, 5_000_000)]),
    ]);
    alpaca.obtenerCadena = async (t) => ({
        snapshots: { [`${t}${occFecha(35)}P00095000`]: t.startsWith('CH') ? put(1.0, 1.9) : put(1.5, 1.58) },
    });
    const r = await recomendarWheel({ universo, spots, barras: bs, poder_compra: null });
    assert.equal(r.empresas.length, 5, JSON.stringify(r.descartadas));
    assert.ok(r.empresas.every((e) => e.ticker.startsWith('GR')));
    // Se revisaron las 12 primeras (todas fallan) y aun así siguió hasta encontrar 5
    const chicas2 = r.descartadas.filter((d) => d.ticker.startsWith('CH'));
    assert.ok(chicas2.length >= 10, `revisadas ${chicas2.length}`);
    assert.match(chicas2[0].motivo, /poco líquidas: el spread más chico .* es \d+%/);
});

test('sin ningún vencimiento entre 21 y 60 días, el motivo lo dice', async () => {
    alpaca.obtenerCadena = async (t) => ({ snapshots: { [`${t}${occFecha(10)}P00095000`]: put(1.0, 1.1) } });
    const r = await recomendarWheel({ universo: ['AAA'], spots: { AAA: 100 }, barras: { AAA: barras(100) }, poder_compra: null });
    assert.equal(r.empresas.length, 0);
    assert.match(r.descartadas[0].motivo, /Sin vencimientos con precio entre 21 y 60 días/);
});
