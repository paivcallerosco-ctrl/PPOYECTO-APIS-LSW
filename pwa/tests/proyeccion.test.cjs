// Pruebas del cono de proyección (src/lib/proyeccion.ts): percentiles ordenados, mediana ≈ S·e^((r−σ²/2)t),
// largo del horizonte y vacío sin fechas. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { proyeccionPrecio, percentil } = require('../.test-build/lib/proyeccion.js');
const { habilesEntre } = require('../.test-build/lib/dates.js');

const HOY = '2026-11-19';
const FECHAS = habilesEntre(HOY, '2026-12-18'); // hasta el vencimiento mensual

test('percentil con interpolación lineal', () => {
  assert.equal(percentil([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(percentil([10, 20], 0.5), 15);
  assert.ok(Number.isNaN(percentil([], 0.5)));
});

test('un punto por día hábil futuro y percentiles ordenados P10 < P50 < P90', () => {
  const c = proyeccionPrecio(100, 0.3, HOY, FECHAS, 'TEST');
  assert.equal(c.length, FECHAS.length);
  assert.equal(c[c.length - 1].fecha, '2026-12-18');
  for (const p of c) assert.ok(p.p10 < p.p50 && p.p50 < p.p90, p.fecha);
  // el cono se abre con el tiempo
  assert.ok(c[c.length - 1].p90 - c[c.length - 1].p10 > c[0].p90 - c[0].p10);
});

test('mediana ≈ S·e^((r − σ²/2)·t) y banda ≈ S·e^(… ± 1.2816·σ√t) (tolerancia 1.5%)', () => {
  const S = 100, s = 0.3, r = 0.05;
  const ult = proyeccionPrecio(S, s, HOY, FECHAS, 'TEST', 6000).at(-1);
  const t = ult.t;
  const med = S * Math.exp((r - s * s / 2) * t);
  assert.ok(Math.abs(ult.p50 / med - 1) < 0.015, `${ult.p50} vs ${med}`);
  assert.ok(Math.abs(ult.p90 / (med * Math.exp(1.2816 * s * Math.sqrt(t))) - 1) < 0.015);
  assert.ok(Math.abs(ult.p10 / (med * Math.exp(-1.2816 * s * Math.sqrt(t))) - 1) < 0.015);
});

test('reproducible con la misma semilla y vacío sin vencimiento / datos', () => {
  assert.deepEqual(proyeccionPrecio(100, 0.3, HOY, FECHAS, 'AAPL'), proyeccionPrecio(100, 0.3, HOY, FECHAS, 'AAPL'));
  assert.deepEqual(proyeccionPrecio(100, 0.3, HOY, [], 'AAPL'), []);
  assert.deepEqual(proyeccionPrecio(100, 0.3, HOY, ['2026-11-18'], 'AAPL'), []); // fechas pasadas no cuentan
  assert.deepEqual(proyeccionPrecio(0, 0.3, HOY, FECHAS, 'AAPL'), []);
});
