// Pruebas de "Mejor entrada en los próximos 15 días" (src/lib/entrada15.ts). Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { diasDeEntrada, piernasProyectadas, plAlVencer, evaluarProximosDias, DTE_MINIMO } = require('../.test-build/lib/entrada15.js');
const { blackScholes } = require('../.test-build/lib/quant.js');

const HOY = '2026-11-19';
// Plan mínimo: Wheel (vende 1 put 95) que vence el 18 dic 2026 (29 días), prima "real" de la cadena 1.80
const putVendido = (extra = {}) => ({
  estrategia: 'wheel', ticker: 'TEST', hoy: HOY, spot: 100, iv: 0.3, input: { contratos: 1 },
  piernas: [{ accion: 'VENTA', tipo: 'PUT', strike: 95, cantidad: 1, prima: 1.8, vence: '2026-12-18', dte: 29, delta: -0.25, gamma: 0, theta: 0, vega: 0, iv: 0.3, cotizada: true }],
  fechaFin: '2026-12-18', dteFin: 29, strikePrincipal: 95, strikeSecundario: null, ...extra,
});

test('días de entrada: hábiles de hoy a hoy + 15, sin fin de semana ni Thanksgiving (26 nov)', () => {
  assert.deepEqual(diasDeEntrada(HOY), ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
});

test('hoy usa la prima real; los días siguientes se proyectan con Black-Scholes y el put vale menos (theta)', () => {
  const plan = putVendido();
  assert.equal(piernasProyectadas(plan, 0)[0].prima, 1.8);
  const p8 = piernasProyectadas(plan, 8)[0];
  assert.equal(p8.dte, 21);
  assert.ok(Math.abs(p8.prima - blackScholes('PUT', 100, 95, 21 / 365, 0.3).precio) < 1e-12);
  assert.ok(piernasProyectadas(plan, 14)[0].prima < p8.prima);
  assert.equal(p8.cotizada, false);
});

test('P/L al vencer de un put vendido: prima − intrínseco, × 100', () => {
  const piernas = putVendido().piernas;
  assert.equal(plAlVencer(piernas, 1, 120), 180);
  assert.ok(Math.abs(plAlVencer(piernas, 1, 90) - (1.8 - 5) * 100) < 1e-9);
});

test('tabla: fila de hoy real, una sola mejor, y sin filas con menos de 7 días al vencer', () => {
  const filas = evaluarProximosDias(putVendido(), [], 400);
  assert.equal(filas.length, 11);
  assert.equal(filas[0].real, true);
  assert.ok(filas.slice(1).every((f) => !f.real));
  assert.equal(filas.filter((f) => f.mejor).length, 1);
  const corto = evaluarProximosDias(putVendido({ dteFin: 12, fechaFin: '2026-12-01', piernas: [{ ...putVendido().piernas[0], dte: 12, vence: '2026-12-01' }] }), [], 200);
  assert.ok(corto.every((f) => f.dte >= DTE_MINIMO));
  assert.ok(corto.length < 11);
});

test('eventos reales del calendario entre la entrada y el vencimiento (sin OpEx)', () => {
  const cal = [{ fecha: '2026-12-09', tipo: 'FOMC', etiqueta: '' }, { fecha: '2026-11-24', tipo: 'RESULTADOS', etiqueta: '' }, { fecha: '2026-12-18', tipo: 'OPEX', etiqueta: '' }];
  const filas = evaluarProximosDias(putVendido(), cal, 200);
  assert.deepEqual(filas[0].eventos, ['junta FOMC 09/12', 'resultados 24/11']);
  assert.deepEqual(filas.find((f) => f.fecha === '2026-11-25').eventos, ['junta FOMC 09/12']);
});
