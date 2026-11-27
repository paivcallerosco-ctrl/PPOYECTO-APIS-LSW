// Pruebas del semáforo de compatibilidad (src/lib/semaforo.ts): verde / amarillo / rojo y su motivo.
// Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { semaforo, semaforoPuntaje, UMBRALES_SEMAFORO } = require('../.test-build/lib/semaforo.js');

// Evaluación mínima con lo que el semáforo lee
const ev = ({ compat = 70, prob = 0.6, vetos = [], cotizado = true, liquidez = 80, sinDatos = 0 } = {}) => ({
  compatibilidad: compat, mc: { probabilidad: prob }, vetos, plan: { cotizado },
  puntajes: [{ id: 'liquidez', sub: liquidez, razon: '' }, ...Array.from({ length: sinDatos }, (_, i) => ({ id: `c${i}`, sub: 0, razon: '', sinDatos: true }))],
});

test('verde: cumple compatibilidad ≥ 62, probabilidad ≥ 50%, sin vetos y con precios reales', () => {
  const s = semaforo(ev());
  assert.equal(s.luz, 'VERDE');
  assert.equal(s.titulo, 'Cumple');
  assert.equal(UMBRALES_SEMAFORO.compatVerde, 62);
});

test('amarillo: compatibilidad media, probabilidad baja, precios estimados o datos parciales', () => {
  assert.equal(semaforo(ev({ compat: 55 })).luz, 'AMARILLO');
  assert.match(semaforo(ev({ compat: 61.96 })).motivo, /compatibilidad media 61\.9 \(verde desde 62\)/); // truncado, no "62.0"
  assert.match(semaforo(ev({ prob: 0.4 })).motivo, /probabilidad de ganar 40%/);
  assert.match(semaforo(ev({ prob: 0.496 })).motivo, /probabilidad de ganar 49% \(verde desde 50%\)/); // truncado, no "50%"
  assert.match(semaforo(ev({ cotizado: false })).motivo, /sin cotización real/);
  assert.match(semaforo(ev({ sinDatos: 2 })).motivo, /2 cores sin datos/);
  assert.equal(semaforo(ev({ sinDatos: 1 })).luz, 'VERDE');
});

test('rojo: veto, liquidez baja, compatibilidad < 50 o el recomendador no encontró contrato', () => {
  const v = semaforo(ev({ vetos: ['Spread de las opciones en el dinero de 14.0% (más de 10%): ilíquida.'] }));
  assert.equal(v.luz, 'ROJO');
  assert.equal(v.titulo, 'No cumple');
  assert.match(v.motivo, /Spread/);
  assert.match(semaforo(ev({ liquidez: 20 })).motivo, /liquidez baja \(20\/100/);
  assert.match(semaforo(ev({ compat: 45 })).motivo, /compatibilidad 45.0 \(mínimo 50\)/);
  assert.deepEqual(semaforo(null, { descartada: 'sin LEAPS con delta ≥ 0.80' }), { luz: 'ROJO', titulo: 'No cumple', motivo: 'sin LEAPS con delta ≥ 0.80' });
});

test('sin evaluación: amarillo si faltan datos, null mientras se califica', () => {
  assert.equal(semaforo(null, { error: 'timeout' }).luz, 'AMARILLO');
  assert.equal(semaforo(null), null);
});

test('semáforo con el puntaje del recomendador (panel del Mercado)', () => {
  assert.equal(semaforoPuntaje(80).luz, 'VERDE');
  assert.equal(semaforoPuntaje(55).luz, 'AMARILLO');
  assert.equal(semaforoPuntaje(30).luz, 'ROJO');
  assert.equal(semaforoPuntaje(undefined), null);
});

test('cores apagados: verde/amarillo solo con vetos y probabilidad, nunca rojo por compatibilidad 0', () => {
  const v = semaforo({ ...ev({ compat: 0, liquidez: 5 }), sinCores: true, coresActivos: [] });
  assert.equal(v.luz, 'VERDE');
  assert.match(v.motivo, /cores apagados/);
  assert.equal(semaforo({ ...ev({ compat: 0, prob: 0.3 }), sinCores: true, coresActivos: [] }).luz, 'AMARILLO');
  // Los vetos siguen mandando aunque no haya cores
  assert.equal(semaforo({ ...ev({ compat: 0, vetos: ['Spread de 14%'] }), sinCores: true, coresActivos: [] }).luz, 'ROJO');
});

test('liquidez: si el core está apagado no pone rojo; encendido sí', () => {
  assert.equal(semaforo({ ...ev({ liquidez: 10 }), coresActivos: ['tendencia', 'volatilidad'] }).luz, 'VERDE');
  assert.equal(semaforo({ ...ev({ liquidez: 10 }), coresActivos: ['liquidez'] }).luz, 'ROJO');
});

test('contrato que no cabe en tu cuenta: verde baja a amarillo con el aviso; rojo se queda rojo', () => {
  const aviso = 'Pide $6,987 y tu cuenta tiene $702 de poder de compra para opciones';
  const v = semaforo(ev(), { avisoCapital: aviso });
  assert.equal(v.luz, 'AMARILLO');
  assert.match(v.motivo, /no cabe en tu cuenta: Pide \$6,987/);
  const a = semaforo(ev({ prob: 0.4 }), { avisoCapital: aviso });
  assert.equal(a.luz, 'AMARILLO');
  assert.match(a.motivo, /probabilidad de ganar 40%.*no cabe en tu cuenta/);
  assert.equal(semaforo(ev({ vetos: ['x'] }), { avisoCapital: aviso }).luz, 'ROJO');
  assert.equal(semaforo(ev(), { avisoCapital: null }).luz, 'VERDE');
});
