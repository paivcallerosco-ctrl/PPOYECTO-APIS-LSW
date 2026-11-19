// Pruebas de la referencia "¿Cómo funciona?" (src/lib/guiaEstrategias.ts): que el diagrama de pago de cada estrategia
// tenga la forma de libro. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { GUIAS, curvaPayoff, primaEjemplo } = require('../.test-build/lib/guiaEstrategias.js');

const enS = (curva, S) => curva.reduce((m, p) => (Math.abs(p.S - S) < Math.abs(m.S - S) ? p : m)).pl;

test('las 4 estrategias tienen objetivo, cómo gana, riesgo y piernas', () => {
  for (const id of ['wheel', 'pmcc', 'ratio_backspread', 'gamma_scalping']) {
    const g = GUIAS[id];
    assert.ok(g.objetivo && g.comoGana && g.riesgo && g.piernas.length, id);
  }
});

test('Wheel (put vendido): gana la prima arriba del strike y pierde abajo de K − prima', () => {
  const c = curvaPayoff(GUIAS.wheel.piernas);
  const prima = primaEjemplo(GUIAS.wheel.piernas[0]);
  assert.ok(Math.abs(enS(c, 120) - prima) < 1e-9);
  assert.ok(enS(c, 95 - prima - 1) < 0);
  assert.ok(enS(c, 60) < enS(c, 80));
});

test('Call backspread: crédito si cae, pérdida máxima en 110, ganancia creciente arriba (caso de referencia ≈ 0.89 / −9.11)', () => {
  const c = curvaPayoff(GUIAS.ratio_backspread.piernas);
  assert.ok(Math.abs(enS(c, 70) - 0.89) < 0.02);
  assert.ok(Math.abs(enS(c, 110) + 9.11) < 0.02);
  assert.ok(enS(c, 140) > enS(c, 130));
});

test('Gamma scalping (straddle): forma de V con el mínimo en el strike', () => {
  const c = curvaPayoff(GUIAS.gamma_scalping.piernas);
  const min = c.reduce((m, p) => (p.pl < m.pl ? p : m));
  assert.equal(min.S, 100);
  assert.ok(enS(c, 70) > 0 && enS(c, 130) > 0);
});

test('PMCC: la LEAPS sigue viva (Black-Scholes) y la ganancia queda topada arriba de la corta', () => {
  const c = curvaPayoff(GUIAS.pmcc.piernas);
  assert.ok(enS(c, 70) < 0);
  assert.ok(enS(c, 110) > 0);
  assert.ok(Math.abs(enS(c, 140) - enS(c, 130)) < 1.5); // casi plano: lo que gana la LEAPS lo pierde la corta
});
