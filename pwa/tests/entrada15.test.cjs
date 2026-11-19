// Pruebas de "Mejor entrada en los próximos 15 días" (src/lib/entrada15.ts). Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { diasDeEntrada, piernasProyectadas, plAlVencer, evaluarProximosDias, evaluarEntradas, normalizarDias, DTE_MINIMO, DIAS_MAX_VENTANA } = require('../.test-build/lib/entrada15.js');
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
  const filas = evaluarProximosDias(putVendido(), [], { trayectorias: 400 });
  assert.equal(filas.length, 11);
  assert.equal(filas[0].real, true);
  assert.ok(filas.slice(1).every((f) => !f.real));
  assert.equal(filas.filter((f) => f.mejor).length, 1);
  const corto = evaluarProximosDias(putVendido({ dteFin: 12, fechaFin: '2026-12-01', piernas: [{ ...putVendido().piernas[0], dte: 12, vence: '2026-12-01' }] }), [], { trayectorias: 200 });
  assert.ok(corto.every((f) => f.dte >= DTE_MINIMO));
  assert.ok(corto.length < 11);
});

test('eventos reales del calendario entre la entrada y el vencimiento (sin OpEx)', () => {
  const cal = [{ fecha: '2026-12-09', tipo: 'FOMC', etiqueta: '' }, { fecha: '2026-11-24', tipo: 'RESULTADOS', etiqueta: '' }, { fecha: '2026-12-18', tipo: 'OPEX', etiqueta: '' }];
  const filas = evaluarProximosDias(putVendido(), cal, { trayectorias: 200 });
  assert.deepEqual(filas[0].eventos, ['junta FOMC 09/12', 'resultados 24/11']);
  assert.deepEqual(filas.find((f) => f.fecha === '2026-11-25').eventos, ['junta FOMC 09/12']);
});

// ---------- horizonte de N días (lo elige la persona) ----------
// Plan de otro vencimiento real cargado (lo que haría construirPlan con esa cadena): put 95 que vence en `vence`
const planCon = (vence) => {
  const dte = Math.round((Date.parse(`${vence}T00:00:00Z`) - Date.parse(`${HOY}T00:00:00Z`)) / 864e5);
  return putVendido({ fechaFin: vence, dteFin: dte, faltanCadenas: [], piernas: [{ ...putVendido().piernas[0], vence, dte, prima: 2.6 }] });
};
const RAPIDO = { trayectorias: 150 };

test('normalizarDias: enteros de 1 a 90; lo demás no es válido', () => {
  assert.equal(DIAS_MAX_VENTANA, 90);
  assert.equal(normalizarDias('1'), 1);
  assert.equal(normalizarDias(60), 60);
  for (const x of ['0', '91', '2.5', '', 'abc', -3, null, undefined]) assert.equal(normalizarDias(x), null, String(x));
  assert.throws(() => evaluarEntradas(putVendido(), [], { dias: 0 }), RangeError);
  assert.throws(() => evaluarEntradas(putVendido(), [], { dias: 120 }), RangeError);
});

test('N = 1 y N = 5: solo los días hábiles de esa ventana', () => {
  assert.deepEqual(evaluarProximosDias(putVendido(), [], { ...RAPIDO, dias: 1 }).map((f) => f.fecha), ['2026-11-19', '2026-11-20']);
  assert.deepEqual(evaluarProximosDias(putVendido(), [], { ...RAPIDO, dias: 5 }).map((f) => f.fecha), ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24']);
  assert.equal(evaluarProximosDias(putVendido(), [], RAPIDO).length, 11); // 15 por defecto
});

test('N = 60: cuando el contrato ya vencería se rola al siguiente vencimiento REAL cargado', () => {
  const pedidos = [];
  const r = evaluarEntradas(putVendido(), [], { ...RAPIDO, dias: 60, vencimientos: ['2026-12-18', '2027-01-15', '2027-02-19'], planPara: (v) => { pedidos.push(v); return planCon(v); } });
  assert.equal(r.dias, 60);
  const originales = r.filas.filter((f) => !f.rolado);
  assert.ok(originales.every((f) => f.vence === '2026-12-18' && f.dte >= DTE_MINIMO));
  const rolados = r.filas.filter((f) => f.rolado);
  assert.ok(rolados.length > 0);
  assert.ok(rolados.every((f) => f.dte >= DTE_MINIMO && f.vence > '2026-12-18' && !f.real));
  assert.ok(rolados.every((f) => ['2027-01-15', '2027-02-19'].includes(f.vence)));
  assert.equal(r.sinVencimiento.length, 0);
  assert.equal(new Set(pedidos).size, pedidos.length); // cada vencimiento se arma una sola vez
  assert.equal(r.filas.filter((f) => f.mejor).length, 1);
});

test('N = 60 sin vencimientos cargados más lejos: esos días se reportan, no se inventan', () => {
  const r = evaluarEntradas(putVendido(), [], { ...RAPIDO, dias: 60, vencimientos: ['2026-12-18'], planPara: planCon });
  assert.ok(r.filas.every((f) => f.vence === '2026-12-18'));
  assert.ok(r.sinVencimiento.length > 0);
  assert.equal(r.sinVencimiento[0], '2026-12-14'); // 18 dic − 7 días = el primer día que ya no alcanza
  // si planPara no puede armar el plan (cadena faltante) también se reporta
  const r2 = evaluarEntradas(putVendido(), [], { ...RAPIDO, dias: 60, vencimientos: ['2027-01-15'], planPara: () => null });
  assert.ok(r2.sinVencimiento.length > 0);
});

test('rolar: elige el vencimiento con días más parecidos al plan y nunca uno lejano como la LEAPS', () => {
  // Desde el 18 dic: 15 ene deja 28 días (el plan tenía 29) y la LEAPS 21 ene 2028 deja ~400: debe elegir 15 ene
  const r = evaluarEntradas(putVendido(), [], { ...RAPIDO, dias: 45, vencimientos: ['2026-12-18', '2027-01-15', '2028-01-21'], planPara: planCon });
  const rolados = r.filas.filter((f) => f.rolado);
  assert.ok(rolados.length > 0);
  assert.ok(rolados.every((f) => f.vence === '2027-01-15'), rolados.map((f) => f.vence).join(','));
  // Solo la LEAPS disponible: no se usa; esos días se reportan sin vencimiento
  const r2 = evaluarEntradas(putVendido(), [], { ...RAPIDO, dias: 45, vencimientos: ['2028-01-21'], planPara: planCon });
  assert.ok(r2.filas.every((f) => !f.rolado));
  assert.ok(r2.sinVencimiento.length > 0);
});
