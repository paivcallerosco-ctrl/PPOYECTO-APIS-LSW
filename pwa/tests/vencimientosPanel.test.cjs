// Pruebas de elegir cualquier vencimiento real en el panel operativo (src/lib/vencimientosPanel.ts).
// Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { vencimientoMasCercano, avisoVencimiento, RANGO_DTE, DIAS_MAX_CONTRATO, dentroDelMaximo } = require('../.test-build/lib/vencimientosPanel.js');

// Fechas reales de AAPL del 19 nov 2026 (respuesta de GET /cadenas-opciones/AAPL/vencimientos)
const LISTA = [
  { fecha: '2026-11-20', dias: 1, tipo: 'MENSUAL', contratos: 97 },
  { fecha: '2026-11-27', dias: 8, tipo: 'SEMANAL', contratos: 76 },
  { fecha: '2026-12-04', dias: 15, tipo: 'SEMANAL', contratos: 74 },
  { fecha: '2026-12-11', dias: 22, tipo: 'SEMANAL', contratos: 63 },
  { fecha: '2026-12-18', dias: 29, tipo: 'MENSUAL', contratos: 102 },
  { fecha: '2026-12-31', dias: 42, tipo: 'TRIMESTRAL', contratos: 51 },
  { fecha: '2027-01-15', dias: 57, tipo: 'MENSUAL', contratos: 120 },
];

test('vencimiento real más cercano a N días (empate: el más corto)', () => {
  assert.equal(vencimientoMasCercano(LISTA, 20).fecha, '2026-12-11');
  assert.equal(vencimientoMasCercano(LISTA, 30).fecha, '2026-12-18');
  assert.equal(vencimientoMasCercano(LISTA, 50).fecha, '2027-01-15'); // 57 queda a 7 y 42 a 8
  assert.equal(vencimientoMasCercano(LISTA, 500).fecha, '2027-01-15');
  assert.equal(vencimientoMasCercano(LISTA, 1).fecha, '2026-11-20');
  assert.equal(vencimientoMasCercano([], 30), null);
});

test('aviso amarillo fuera del rango usual de cada estrategia; dentro del rango no avisa', () => {
  assert.deepEqual(RANGO_DTE.wheel, [21, 45]);
  assert.equal(avisoVencimiento('wheel', 29), null);
  assert.match(avisoVencimiento('wheel', 8), /menos de lo usual.*21 a 45/);
  assert.match(avisoVencimiento('wheel', 57), /más de lo usual/);
  assert.equal(avisoVencimiento('gamma_scalping', 57), null);
  assert.equal(avisoVencimiento('gamma_scalping', 29), null); // el mensual que suele elegir el recomendador
  assert.match(avisoVencimiento('gamma_scalping', 15), /menos de lo usual/);
});

test('PMCC: la corta debe vencer antes que la LEAPS', () => {
  assert.match(avisoVencimiento('pmcc', 30, { fecha: '2028-01-21', venceLeaps: '2028-01-21' }), /ANTES que la LEAPS/);
  assert.equal(avisoVencimiento('pmcc', 30, { fecha: '2026-12-18', venceLeaps: '2028-01-21' }), null);
});

test('máximo 1 año: fuera las fechas de más de 365 días (y las de hoy)', () => {
  assert.equal(DIAS_MAX_CONTRATO, 365);
  const lista = [...LISTA, { fecha: '2027-11-19', dias: 365, tipo: 'SEMANAL', contratos: 10 }, { fecha: '2027-12-17', dias: 393, tipo: 'MENSUAL', contratos: 40 }, { fecha: '2026-11-19', dias: 0, tipo: 'SEMANAL', contratos: 5 }];
  const r = dentroDelMaximo(lista);
  assert.ok(r.every((v) => v.dias >= 1 && v.dias <= 365));
  assert.equal(r[r.length - 1].fecha, '2027-11-19');
  // pedir 500 días toma el más cercano a 365 dentro de lo permitido
  assert.equal(vencimientoMasCercano(r, Math.min(500, DIAS_MAX_CONTRATO)).fecha, '2027-11-19');
});
