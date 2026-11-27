// Pruebas de "Mejor entrada en los próximos 15 días" (src/lib/entrada15.ts). Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { diasDeEntrada, piernasProyectadas, plAlVencer, evaluarProximosDias, DTE_MINIMO, strikesCandidatos, evaluarDiaYStrike, STRIKES_POR_DIA } = require('../.test-build/lib/entrada15.js');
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

// ---------- Qué día Y con qué strike (lo que faltaba de lo que pidió el profesor) ----------

const contrato = (tipo, strike, prima, vence = '2026-12-18') => ({ occ: `T${tipo[0]}${strike}`, tipo, strike, vence, bid: prima - 0.05, ask: prima + 0.05, prima, volumen: 10, iv: 0.3, delta: null, gamma: null, theta: null, vega: null });
// Plan de un put vendido con strike k y prima p (lo que armaría construirPlan con la cadena real)
const putEn = (k, p) => putVendido({ strikePrincipal: k, piernas: [{ ...putVendido().piernas[0], strike: k, prima: p }] });

test('strikesCandidatos: Wheel compara 5 puts reales fuera del dinero alrededor del del contrato (incluido)', () => {
  const cadena = [80, 85, 88, 90, 92, 95, 97, 100, 105].map((k) => contrato('PUT', k, Math.max(0.2, (k - 80) / 5)));
  const ks = strikesCandidatos(putVendido(), cadena);
  assert.equal(ks.length, STRIKES_POR_DIA);
  assert.ok(ks.includes(95), 'incluye el strike del contrato');
  assert.ok(ks.every((k) => k < 100), 'Wheel: solo puts fuera del dinero (strike < precio 100)');
  assert.deepEqual(ks, [88, 90, 92, 95, 97]);
  // Sin precio en la cadena no cuenta; sin cadena, solo el del contrato
  assert.deepEqual(strikesCandidatos(putVendido(), [contrato('PUT', 90, 0), contrato('PUT', 95, 1.8)]), [95]);
  assert.deepEqual(strikesCandidatos(putVendido(), null), [95]);
  // Con centro fijo (el del recomendador) la lista no se recorre al cambiar el strike del contrato
  assert.deepEqual(strikesCandidatos(putEn(97, 2.5), cadena, 5, 95), [88, 90, 92, 95, 97]);
  assert.deepEqual(strikesCandidatos(putEn(80, 0.2), cadena, 5, 95), [80, 88, 90, 92, 95, 97], 'si el contrato quedó fuera, se agrega');
});

test('strikesCandidatos: PMCC solo calls cortas arriba del precio y de la LEAPS; Gamma solo strikes con call Y put', () => {
  const pmcc = { ...putVendido(), estrategia: 'pmcc', strikePrincipal: 105, strikeSecundario: 80,
    piernas: [{ ...putVendido().piernas[0], accion: 'COMPRA', tipo: 'CALL', strike: 80, vence: '2027-12-17' }, { ...putVendido().piernas[0], tipo: 'CALL', strike: 105 }] };
  const calls = [95, 100, 102.5, 105, 107.5, 110, 115].map((k) => contrato('CALL', k, 1));
  assert.ok(strikesCandidatos(pmcc, calls).every((k) => k > 100));
  const gamma = { ...putVendido(), estrategia: 'gamma_scalping', strikePrincipal: 100,
    piernas: [{ ...putVendido().piernas[0], accion: 'COMPRA', tipo: 'CALL', strike: 100 }, { ...putVendido().piernas[0], accion: 'COMPRA', tipo: 'PUT', strike: 100 }] };
  const cad = [...[95, 100, 105].map((k) => contrato('CALL', k, 2)), ...[100, 105].map((k) => contrato('PUT', k, 2))];
  assert.deepEqual(strikesCandidatos(gamma, cad), [100, 105]);
});

test('precio proyectado: si la proyección dice que la acción baja, el put vale más ese día', () => {
  const plan = putVendido();
  const igual = piernasProyectadas(plan, 7)[0].prima;
  const baja = piernasProyectadas(plan, 7, 94)[0].prima;
  assert.ok(baja > igual, `${baja} > ${igual}`);
  const filas = evaluarProximosDias(plan, [], 200, { precios: { '2026-11-30': 97 } });
  const f = filas.find((x) => x.fecha === '2026-11-30');
  assert.equal(f.spot, 97);
  assert.equal(f.spotProyectado, true);
  assert.equal(filas[0].spotProyectado, false, 'hoy siempre con el precio real');
});

test('evaluarDiaYStrike: marca el mejor strike de cada día y UNA mejor combinación de día y strike', () => {
  const candidatos = [putEn(90, 0.9), putEn(92, 1.2), putEn(95, 1.8), putEn(97, 2.5)].map((plan) => ({ strike: plan.strikePrincipal, plan, vetos: [] }));
  const r = evaluarDiaYStrike(candidatos, [], { trayectorias: 300 });
  assert.deepEqual(r.strikes, [90, 92, 95, 97]);
  assert.ok(r.dias.length >= 8);
  for (const d of r.dias) {
    assert.equal(d.filas.length, 4, 'cada día compara los 4 strikes');
    assert.ok(d.mejor && d.filas.includes(d.mejor));
  }
  assert.ok(r.mejor);
  assert.equal(r.dias.flatMap((d) => d.filas).filter((f) => f.mejor).length, 1, 'una sola ★');
  // La mejor de toda la tabla es la mejor de su día
  assert.ok(r.dias.some((d) => d.mejor === r.mejor));
});

test('evaluarDiaYStrike: un strike con veto se muestra pero nunca gana; si todos tienen veto no hay mejor', () => {
  const a = { strike: 95, plan: putEn(95, 1.8), vetos: [] };
  const b = { strike: 97, plan: putEn(97, 9.9), vetos: ['Spread de las opciones de 14%: ilíquida.'] }; // prima absurda: ganaría si contara
  const r = evaluarDiaYStrike([a, b], [], { trayectorias: 300 });
  assert.equal(r.mejor.strike, 95);
  assert.ok(r.dias.every((d) => d.filas.some((f) => f.strike === 97 && f.vetos.length)));
  const nada = evaluarDiaYStrike([{ ...a, vetos: ['x'] }, b], [], { trayectorias: 100 });
  assert.equal(nada.mejor, null);
  assert.ok(nada.dias.every((d) => d.mejor === null));
});

