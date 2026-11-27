// Pruebas del guardado en el navegador (src/lib/guardadoLocal.ts). En Node no hay IndexedDB: se prueba que, sin
// almacenamiento, todo sigue funcionando (no truena y simplemente no hay nada guardado). El guardado real se prueba
// en el navegador con la app completa. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { leerLocal, guardarLocal, MAX_REGISTROS } = require('../.test-build/lib/guardadoLocal.js');

test('sin IndexedDB (modo incógnito bloqueado, Node): leer da null y guardar no truena', async () => {
  assert.equal(typeof indexedDB, 'undefined');
  assert.equal(await leerLocal('alpaca|KO'), null);
  await guardarLocal('alpaca|KO', { velas: [] }, Date.now() + 60_000);
  assert.equal(await leerLocal('alpaca|KO'), null);
  assert.ok(MAX_REGISTROS >= 20, 'alcanza para las ~20 empresas del panel de Mercado');
});
