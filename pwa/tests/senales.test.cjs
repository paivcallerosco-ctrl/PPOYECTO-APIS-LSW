// Pruebas de la señal de entrada CONFIRMADA (lib/matematica.ts → confirmar, lib/tendencia.ts → crucesMedias y
// lib/indicadores.ts → senalesIndicadores): la señal se marca VELAS_CONFIRMACION velas después del cruce y solo si
// el cruce se sostuvo. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { confirmar, VELAS_CONFIRMACION } = require('../.test-build/lib/matematica.js');
const { crucesMedias } = require('../.test-build/lib/tendencia.js');
const { senalesIndicadores } = require('../.test-build/lib/indicadores.js');

const velasDe = (n) => Array.from({ length: n }, (_, i) => ({ fecha: `2026-01-${String(i + 1).padStart(2, '0')}`, o: 100, h: 101 + i * 0.01, l: 99 - i * 0.01, c: 100, v: 1e6 }));

test('confirmar: idx + N solo si la condición se cumple en todas las velas y la vela ya existe', () => {
  assert.equal(VELAS_CONFIRMACION, 2);
  assert.equal(confirmar(3, 2, 10, () => true), 5);
  assert.equal(confirmar(3, 2, 10, (k) => k !== 4), null); // se deshizo en la vela 4
  assert.equal(confirmar(8, 2, 10, () => true), null); // todavía no pasan 2 velas: pendiente
  assert.equal(confirmar(3, 0, 10, () => true), 3);
});

test('cruce de medias que se sostiene: la señal va 2 velas después, con el cruce real en idxCruce', () => {
  const v = velasDe(12);
  const m20 = [1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3];
  const m50 = Array(12).fill(2);
  const r = crucesMedias(v, m20, m50);
  assert.equal(r.length, 1);
  assert.deepEqual({ idx: r[0].idx, idxCruce: r[0].idxCruce, tipo: r[0].tipo }, { idx: 6, idxCruce: 4, tipo: 'COMPRA' });
  assert.equal(r[0].precio, v[6].l);
  assert.match(r[0].motivo, /cruzó arriba de SMA50 el 2026-01-05 y se sostuvo 2 velas \(confirmada el 2026-01-07\)/);
  // sin confirmación (N = 0) la señal queda en el cruce, como antes
  assert.equal(crucesMedias(v, m20, m50, 0)[0].idx, 4);
});

test('cruce que se regresa antes de confirmar: NO hay señal (era ruido)', () => {
  const v = velasDe(12);
  const m20 = [1, 1, 1, 1, 3, 1, 1, 1, 1, 1, 1, 1]; // cruza arriba en 4 y se regresa en 5
  const m50 = Array(12).fill(2);
  assert.deepEqual(crucesMedias(v, m20, m50).filter((c) => c.tipo === 'COMPRA'), []);
});

test('venta confirmada y cruce en las últimas velas = pendiente (sin señal todavía)', () => {
  const v = velasDe(10);
  const venta = crucesMedias(v, [3, 3, 3, 1, 1, 1, 1, 1, 1, 1], Array(10).fill(2));
  assert.deepEqual(venta.map((c) => [c.tipo, c.idxCruce, c.idx]), [['VENTA', 3, 5]]);
  const pendiente = crucesMedias(v, [1, 1, 1, 1, 1, 1, 1, 1, 3, 3], Array(10).fill(2));
  assert.deepEqual(pendiente, []);
});

test('MACD: las señales también salen confirmadas (el histograma se quedó del mismo lado)', () => {
  // Bajada, luego subida sostenida: el histograma pasa a positivo y se queda
  const c = [...Array.from({ length: 50 }, (_, i) => 120 - i * 0.5), ...Array.from({ length: 30 }, (_, i) => 95 + i * 1.2)];
  const velas = c.map((x, i) => ({ fecha: `d${i}`, o: x, h: x + 1, l: x - 1, c: x, v: 1e6 }));
  const alcistas = senalesIndicadores(velas).filter((s) => s.tipo === 'MACD_ALCISTA');
  assert.equal(alcistas.length, 1);
  assert.match(alcistas[0].motivo, /se sostuvo 2 velas/);
  // Recalculo independiente: la señal está 2 velas después del primer histograma positivo
  const ema = (xs, n) => { const k = 2 / (n + 1); const o = [xs[0]]; for (let i = 1; i < xs.length; i++) o.push(xs[i] * k + o[i - 1] * (1 - k)); return o; };
  const lenta = ema(c, 26);
  const linea = ema(c, 12).map((x, i) => x - lenta[i]);
  const sen = ema(linea, 9);
  const hist = linea.map((x, i) => x - sen[i]);
  const cruce = hist.findIndex((h, i) => i >= 35 && hist[i - 1] <= 0 && h > 0);
  assert.equal(alcistas[0].idx, cruce + 2);
});
