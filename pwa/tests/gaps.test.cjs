// Pruebas de la detección de gaps (src/lib/gaps.ts). Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { detectarGaps, etiquetaGap } = require('../.test-build/lib/gaps.js');
const { GAP_MIN, razonGap } = require('../.test-build/lib/actividad.js');

const v = (fecha, o, h, l, c) => ({ fecha, o, h, l, c, v: 1 });

test('gap alcista y bajista con el mismo umbral de 2% de la actividad inusual', () => {
  assert.equal(GAP_MIN, 0.02);
  const velas = [
    v('2026-11-02', 100, 101, 99, 100),
    v('2026-11-03', 103, 105, 102.5, 104), // +3% → gap alcista
    v('2026-11-04', 101, 102, 100.5, 101), // −2.9% → gap bajista
    v('2026-11-05', 102, 103, 101, 102), // +1% → no
  ];
  const g = detectarGaps(velas);
  assert.deepEqual(g.map((x) => [x.fecha, x.tipo]), [['2026-11-03', 'ALCISTA'], ['2026-11-04', 'BAJISTA']]);
  assert.ok(Math.abs(g[0].pct - 0.03) < 1e-12);
  assert.equal(etiquetaGap(g[0]), 'GAP ↑ +3.0%');
  assert.equal(etiquetaGap(g[1]), 'GAP ↓ −2.9%');
});

test('justo en el umbral cuenta; 1.99% no', () => {
  assert.equal(detectarGaps([v('a', 100, 100, 100, 100), v('b', 102, 103, 101, 102)]).length, 1);
  assert.equal(detectarGaps([v('a', 100, 100, 100, 100), v('b', 101.99, 103, 101, 102)]).length, 0);
});

test('rellenado: la fecha en que el precio regresó al cierre previo; abierto si nunca regresó', () => {
  const velas = [
    v('2026-11-02', 100, 101, 99, 100),
    v('2026-11-03', 104, 106, 103, 105), // gap +4%, no se rellena ese día (mínimo 103 > 100)
    v('2026-11-04', 105, 106, 101, 102),
    v('2026-11-05', 102, 103, 99.5, 100), // mínimo 99.5 ≤ 100 → rellenado
  ];
  assert.equal(detectarGaps(velas)[0].rellenado, '2026-11-05');
  assert.equal(detectarGaps(velas.slice(0, 3))[0].rellenado, null);
  // mismo día: abre con gap y en el día regresa al cierre previo
  assert.equal(detectarGaps([v('a', 100, 100, 100, 100), v('b', 97, 100.5, 96, 99)])[0].rellenado, 'b');
});

test('un fin de semana no es gap por sí solo (viernes → lunes con poco movimiento)', () => {
  const velas = [v('2026-11-13', 100, 101, 99, 100), v('2026-11-16', 100.5, 101, 99.5, 100.2)];
  assert.deepEqual(detectarGaps(velas), []);
  // y la razón de la actividad inusual coincide con la gráfica
  assert.equal(razonGap(velas), null);
  const conGap = [v('2026-11-13', 100, 101, 99, 100), v('2026-11-16', 97, 98, 96, 97)];
  assert.equal(detectarGaps(conGap).length, 1);
  assert.match(razonGap(conGap), /gap de precio hoy −3.0%/);
});
