// Pruebas de las velas de proyección con soportes y resistencias (src/lib/proyeccionVelas.ts).
// Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { proyectarVelas, backtestProyeccion, diasHabilesSiguientes, pendiente, VELAS_PROYECCION, ADX_RUPTURA } = require('../.test-build/lib/proyeccionVelas.js');
const { adx } = require('../.test-build/lib/tendencia.js');
const { atr } = require('../.test-build/lib/matematica.js');

// n velas hábiles que terminan el viernes 2026-11-20; precio(i) da el cierre
const serie = (n, precio, rango = 2) => {
  const fechas = [];
  let d = new Date(Date.UTC(2026, 10, 20));
  while (fechas.length < n) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) fechas.unshift(d.toISOString().slice(0, 10));
    d = new Date(d.getTime() - 864e5);
  }
  return fechas.map((fecha, i) => {
    const c = precio(i);
    const o = i ? precio(i - 1) : c;
    return { fecha, o, h: Math.max(o, c) + rango / 2, l: Math.min(o, c) - rango / 2, c, v: 1e6 };
  });
};
const sube = serie(150, (i) => 100 + i * 0.5);

test('pendiente de la regresión lineal', () => {
  assert.ok(Math.abs(pendiente([1, 2, 3, 4]) - 1) < 1e-12);
  assert.equal(pendiente([5, 5, 5]), 0);
});

test('10 velas en días hábiles: sin fin de semana ni Thanksgiving (26 nov)', () => {
  assert.deepEqual(diasHabilesSiguientes('2026-11-20'), ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']);
  const p = proyectarVelas(sube, { soportes: [], resistencias: [] });
  assert.equal(p.length, VELAS_PROYECCION);
  assert.equal(p[0].fecha, '2026-11-23');
});

test('determinista, cada vela abre en el cierre anterior y H ≥ max(O,C), L ≤ min(O,C)', () => {
  const a = proyectarVelas(sube);
  assert.deepEqual(a, proyectarVelas(sube));
  assert.equal(a[0].o, sube.at(-1).c);
  a.forEach((v, k) => {
    assert.ok(v.h >= Math.max(v.o, v.c) && v.l <= Math.min(v.o, v.c), v.fecha);
    if (k) assert.equal(v.o, a[k - 1].c);
  });
  assert.deepEqual(proyectarVelas(sube.slice(0, 100)), []); // menos de 130 velas
});

test('sin niveles cerca: sigue la tendencia y se va apagando', () => {
  const p = proyectarVelas(sube, { soportes: [], resistencias: [] });
  assert.ok(p.every((v) => v.evento === 'SIN_NIVEL' && v.texto === 'sin nivel cerca'));
  assert.ok(p[9].c > p[0].c);
  assert.ok(p[9].c - p[8].c < p[1].c - p[0].c); // el drift se amortigua
});

test('rebote en una resistencia fuerte: la mecha toca el nivel, cierra abajo y las siguientes bajan', () => {
  const ult = sube.at(-1).c;
  const R = ult + 2;
  const p = proyectarVelas(sube, { soportes: [], resistencias: [{ precio: R, toques: 6, tipo: 'RESISTENCIA', fuerza: 1 }] });
  const k = p.findIndex((v) => v.evento === 'REBOTE_R');
  assert.ok(k >= 0, JSON.stringify(p.map((v) => v.evento)));
  assert.equal(p[k].h, Math.round(R * 100) / 100);
  assert.ok(p[k].c < R);
  assert.equal(p[k].texto, `rebote en R ${R.toFixed(2)}`);
  assert.ok(p[k + 1].c < p[k].c, 'después del rebote baja');
});

test('ruptura con tendencia fuerte y nivel débil; el nivel roto pasa a ser soporte', () => {
  assert.ok(adx(sube) >= ADX_RUPTURA, `ADX ${adx(sube)}`);
  const ult = sube.at(-1).c;
  const R = ult + 1;
  const p = proyectarVelas(sube, { soportes: [], resistencias: [{ precio: R, toques: 2, tipo: 'RESISTENCIA', fuerza: 0.3 }] });
  const k = p.findIndex((v) => v.evento === 'RUPTURA_R');
  assert.ok(k >= 0);
  assert.ok(p[k].c > R);
  // ya no vuelve a rebotar en R como resistencia
  assert.ok(!p.some((v) => v.evento === 'REBOTE_R'));
  // si el precio regresa a R, ahora lo trata como soporte
  const baja = serie(150, (i) => 100 + i * 0.5 - (i > 140 ? (i - 140) * 0.1 : 0));
  const rot = proyectarVelas(baja, { soportes: [], resistencias: [{ precio: baja.at(-1).c + 0.5, toques: 1, tipo: 'RESISTENCIA', fuerza: 0.2 }] });
  assert.ok(rot.every((v) => v.evento !== 'REBOTE_R'));
});

test('backtest: números entre 0 y 1 y errores positivos con una serie real-ish', () => {
  const ondas = serie(400, (i) => 100 + 10 * Math.sin(i / 15) + i * 0.05);
  const r = backtestProyeccion(ondas);
  assert.ok(r.pruebas > 40);
  assert.ok(r.aciertoDireccion >= 0 && r.aciertoDireccion <= 1);
  assert.ok(r.errorMedioPct > 0 && r.errorMedioAtr > 0);
  assert.ok(r.aciertoEventos == null || (r.aciertoEventos >= 0 && r.aciertoEventos <= 1));
  assert.equal(backtestProyeccion(ondas.slice(0, 120)), null);
  assert.ok(atr(ondas) > 0);
});
