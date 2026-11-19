// Pruebas de las razones de la actividad inusual (src/lib/actividad.ts): gap del día con velas diarias y la unión con
// las razones que manda el backend. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { gapDelDia, razonGap, razonesDe, gapAplica, detalleRazones, etiquetaFuente, mezclarOperaciones, GAP_MIN } = require('../.test-build/lib/actividad.js');

const vela = (fecha, o, c) => ({ fecha, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c, v: 1e6 });
const contrato = (extra = {}) => ({ occ: 'X', tipo: 'CALL', strike: 100, vence: '2026-12-18', volumen: 900, openInterest: 300, ratio: 3, primaTotal: null, razones: [], ...extra });

test('gap del día: apertura de hoy contra el cierre de ayer', () => {
  assert.equal(gapDelDia([vela('2026-11-17', 99, 100)]), null);
  assert.ok(Math.abs(gapDelDia([vela('2026-11-17', 99, 100), vela('2026-11-18', 103, 104)]) - 0.03) < 1e-12);
  assert.equal(GAP_MIN, 0.02);
});

test('razón de gap: solo si |gap| ≥ 2%, con signo', () => {
  assert.equal(razonGap([vela('a', 99, 100), vela('b', 101, 101)]), null); // +1%
  assert.equal(razonGap([vela('a', 99, 100), vela('b', 102.5, 101)]), 'gap de precio hoy +2.5% (apertura vs cierre anterior)');
  assert.equal(razonGap([vela('a', 99, 100), vela('b', 96, 97)]), 'gap de precio hoy −4.0% (apertura vs cierre anterior)');
});

test('razonesDe: usa las del backend y agrega el gap; sin razones del backend arma la regla base con el ratio', () => {
  const velasSinGap = [vela('a', 99, 100), vela('b', 100.5, 101)];
  const velasConGap = [vela('a', 99, 100), vela('b', 105, 104)];
  assert.deepEqual(razonesDe(contrato({ razones: ['volumen 3.0× el open interest', 'bloque grande: 1,200 contratos en el día'] }), velasSinGap),
    ['volumen 3.0× el open interest', 'bloque grande: 1,200 contratos en el día']);
  assert.deepEqual(razonesDe(contrato(), velasConGap), ['volumen 3.0× el open interest', 'gap de precio hoy +5.0% (apertura vs cierre anterior)']);
  assert.deepEqual(razonesDe(contrato({ ratio: null }), velasSinGap), []);
});

test('el gap de hoy cuenta solo en la misma dirección: gap bajista ↔ puts, gap alcista ↔ calls', () => {
  const gapArriba = [vela('a', 99, 100), vela('b', 105, 104)];
  const gapAbajo = [vela('a', 99, 100), vela('b', 96, 97)];
  assert.equal(gapAplica({ tipo: 'CALL' }, gapArriba), true);
  assert.equal(gapAplica({ tipo: 'PUT' }, gapArriba), false);
  assert.equal(gapAplica({ tipo: 'PUT' }, gapAbajo), true);
  assert.equal(gapAplica({ tipo: 'CALL' }, gapAbajo), false);
  assert.deepEqual(razonesDe(contrato({ tipo: 'PUT' }), gapArriba), ['volumen 3.0× el open interest']);
  assert.match(razonesDe(contrato({ tipo: 'PUT' }), gapAbajo).at(-1), /gap de precio hoy −4.0%/);
});

test('cada razón trae su fuente: usa el detalle del backend y marca el gap como definición estándar', () => {
  const det = [{ texto: 'volumen 3.0× el open interest', fuente: 'ESTANDAR', regla: 'convención' }, { texto: 'prima negociada ≈ $1,200,000 (dinero grande)', fuente: 'EQUIPO', regla: 'calibración' }];
  const r = detalleRazones(contrato({ tipo: 'PUT', razonesDetalle: det, razones: det.map((x) => x.texto) }), [vela('a', 99, 100), vela('b', 96, 97)]);
  assert.deepEqual(r.map((x) => x.fuente), ['ESTANDAR', 'EQUIPO', 'ESTANDAR']);
  assert.match(r[2].regla, /umbral de 2%/);
  // backend viejo sin detalle: la regla base es convención del mercado y el resto del equipo
  const viejo = detalleRazones(contrato({ razones: ['volumen 3.0× el open interest', 'vence en 3 días (apuesta de corto plazo)'] }), [vela('a', 99, 100)]);
  assert.deepEqual(viejo.map((x) => x.fuente), ['ESTANDAR', 'EQUIPO']);
  assert.equal(etiquetaFuente('ESTANDAR'), 'Estándar');
});

test('mezclarOperaciones: agrega bloques/sweeps a su contrato y el resumen de odd lots, sin repetir razones', () => {
  const act = { volumenCalls: 1, volumenPuts: 1, openInterestCalls: 1, openInterestPuts: 1, putCall: 1, totalInusuales: 2,
    inusuales: [contrato({ occ: 'A', razones: ['volumen 3.0× el open interest'] }), contrato({ occ: 'B', razones: ['volumen 2.0× el open interest'] })] };
  const sweep = { texto: 'sweep: 1 vez la orden se repartió en 3+ bolsas en el mismo segundo', fuente: 'ESTANDAR', regla: 'r' };
  const op = { sesion: '2026-11-19', nota: 'n', accion: { operaciones: 100, odd_lots: 80, pct_operaciones_odd: 80, pct_acciones_odd: 30, bloques: 1, mayor: 12000 },
    contratos: { A: { razones_detalle: [sweep] }, B: { razones_detalle: [] } } };
  const r = mezclarOperaciones(act, op);
  assert.deepEqual(r.inusuales[0].razones, ['volumen 3.0× el open interest', sweep.texto]);
  assert.deepEqual(r.inusuales[0].razonesDetalle.map((x) => x.fuente), ['ESTANDAR', 'ESTANDAR']);
  assert.deepEqual(r.inusuales[1].razones, ['volumen 2.0× el open interest']);
  assert.equal(r.operaciones.pctOperacionesOdd, 80);
  assert.deepEqual(mezclarOperaciones(r, op).inusuales[0].razones.length, 2); // no se repite
  assert.equal(act.inusuales[0].razones.length, 1); // la original no cambia
});
