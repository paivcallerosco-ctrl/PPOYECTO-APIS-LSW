// Pruebas de las temporalidades cortas de la gráfica (src/lib/intradia.ts): horario regular de Nueva York,
// recorte de 5H / 1D / 1S, aviso de mercado cerrado y etiquetas HH:MM del eje. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { recortarIntradia, enHorarioRegular, horaMinuto, avisoSesion, marcasEje, partesNY, VELAS_5H } = require('../.test-build/lib/intradia.js');

// Velas de 5 min de una sesión: noviembre = horario estándar (NY = UTC−5) → 9:30 NY = 14:30 UTC
const sesion5m = (fecha, { pre = 0, post = 0 } = {}) => {
  const out = [];
  const inicio = Date.parse(`${fecha}T14:30:00Z`) - pre * 300000;
  for (let k = 0; k < 78 + pre + post; k++) {
    const c = 100 + k * 0.01;
    out.push({ t: new Date(inicio + k * 300000).toISOString(), o: c, h: c + 0.05, l: c - 0.05, c, v: 100 });
  }
  return out;
};

test('horario regular: 9:30 entra, 9:25 y 16:00 no (hora de Nueva York, con cambio de horario)', () => {
  assert.equal(enHorarioRegular('2026-11-18T14:30:00Z'), true); // 9:30 EST
  assert.equal(enHorarioRegular('2026-11-18T14:25:00Z'), false);
  assert.equal(enHorarioRegular('2026-11-18T21:00:00Z'), false); // 16:00 EST
  assert.equal(enHorarioRegular('2026-07-15T13:30:00Z'), true); // 9:30 EDT (verano, UTC−4)
  assert.equal(horaMinuto('2026-11-18T14:35:00Z'), '09:35');
  assert.deepEqual(partesNY('2026-11-19T03:00:00Z'), { fecha: '2026-11-18', minutos: 22 * 60 });
});

test('1D: solo la última sesión y sin horario extendido; 5H: las últimas 60 velas de 5 min', () => {
  const barras = [...sesion5m('2026-11-17'), ...sesion5m('2026-11-18', { pre: 12, post: 10 })];
  const d = recortarIntradia(barras, '1D');
  assert.equal(d.velas.length, 78);
  assert.equal(d.ultimaSesion, '2026-11-18');
  assert.deepEqual(d.sesiones, ['2026-11-18']);
  assert.equal(horaMinuto(d.velas[0].t), '09:30');
  assert.equal(horaMinuto(d.velas[77].t), '15:55');
  const h = recortarIntradia(barras, '5H');
  assert.equal(h.velas.length, VELAS_5H);
  assert.equal(horaMinuto(h.velas[0].t), '11:00'); // 16:00 − 5 h
});

test('1S: últimas 5 sesiones aunque lleguen 7; el orden de entrada no importa', () => {
  const dias = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17'];
  const barras = dias.flatMap((f) => sesion5m(f)).reverse();
  const s = recortarIntradia(barras, '1S');
  assert.deepEqual(s.sesiones, dias.slice(-5));
  assert.equal(s.velas.length, 5 * 78);
  assert.ok(s.velas[0].t < s.velas[1].t);
});

test('aviso: sesión de hoy con mercado abierto = sin aviso; fin de semana = última sesión disponible', () => {
  assert.equal(avisoSesion('2026-11-18', new Date('2026-11-18T16:00:00Z')), null); // miércoles 11:00 NY
  assert.match(avisoSesion('2026-11-18', new Date('2026-11-18T22:00:00Z')), /sesión de hoy/); // 17:00 NY
  assert.match(avisoSesion('2026-11-20', new Date('2026-11-22T16:00:00Z')), /última sesión disponible \(2026-11-20\)/); // domingo
  assert.match(avisoSesion(null), /no regresó velas/);
});

test('eje X: marcas HH:MM y la fecha al empezar cada sesión', () => {
  const velas = [...sesion5m('2026-11-17'), ...sesion5m('2026-11-18')].filter((_, i) => i % 6 === 0);
  const m = marcasEje(velas, 8);
  assert.deepEqual(m[0], { i: 0, texto: '17/11', nuevaSesion: true }); // con varias sesiones la primera también lleva fecha
  assert.equal(marcasEje(sesion5m('2026-11-18'), 8)[0].texto, '09:30'); // una sola sesión: empieza con la hora
  assert.ok(m.some((x) => x.nuevaSesion && x.texto === '18/11'));
  assert.ok(m.every((x) => x.nuevaSesion || /^\d\d:\d\d$/.test(x.texto)));
});
