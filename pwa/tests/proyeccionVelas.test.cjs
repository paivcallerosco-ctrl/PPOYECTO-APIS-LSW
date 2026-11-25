// Pruebas de las velas de proyección con soportes y resistencias (src/lib/proyeccionVelas.ts).
// Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { proyectarVelas, backtestProyeccion, proyeccionCompleta, diasHabilesSiguientes, pendiente, cuantil, cuantilesDe, normalAcum, volDiaria, MODELOS, VELAS_PROYECCION, ADX_RUPTURA, Z_80 } = require('../.test-build/lib/proyeccionVelas.js');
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

// Caminata aleatoria con semilla (siempre la misma serie): rendimientos ~ normal con 2% diario
const caminata = (n, semilla = 7, mu = 0) => {
  let x = semilla;
  const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const cierres = [100];
  while (cierres.length < n) cierres.push(cierres.at(-1) * Math.exp(mu + 0.02 * gauss()));
  return serie(n, (i) => cierres[i], 1.5);
};

test('cuantiles, normal acumulada y volatilidad diaria', () => {
  assert.equal(cuantil([3, 1, 2, 4, 5], 0.5), 3);
  assert.equal(cuantil([0, 10], 0.25), 2.5);
  assert.deepEqual(cuantilesDe([1, 2, 3]), { bajo: 0, alto: cuantil([1, 2, 3], 0.92) }); // el proyectado siempre queda adentro
  assert.ok(Math.abs(normalAcum(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalAcum(Z_80) - 0.9) < 1e-4);
  assert.ok(Math.abs(normalAcum(-1.96) - 0.025) < 1e-4);
  const v = volDiaria(caminata(300));
  assert.ok(v > 0.012 && v < 0.03, `σ diaria ${v}`);
});

test('rango probable: contiene al cierre proyectado y se abre con √días', () => {
  const p = proyectarVelas(sube, { soportes: [], resistencias: [] }, VELAS_PROYECCION, { volDiaria: 0.02 });
  p.forEach((v) => assert.ok(v.bajo <= v.c && v.c <= v.alto, v.fecha));
  const ancho = p.map((v) => Math.log(v.alto / v.bajo));
  assert.ok(Math.abs(ancho[0] - 2 * Z_80 * 0.02) < 1e-3, `día 1: ${ancho[0]}`);
  assert.ok(Math.abs(ancho[3] / ancho[0] - 2) < 0.01, 'a 4 días es el doble de ancho que a 1 día (√4 = 2)');
  for (let k = 1; k < p.length; k++) assert.ok(ancho[k] > ancho[k - 1]);
});

test('modelo "se queda igual" (sin tendencia ni S/R): las 10 velas cierran en el precio de hoy', () => {
  const p = proyectarVelas(sube, undefined, VELAS_PROYECCION, { peso: 0, sr: false });
  assert.ok(p.every((v) => v.c === sube.at(-1).c && v.o === v.c && v.evento === 'SIN_NIVEL'));
});

test('backtest walk-forward: compara contra "se queda igual", elige modelo y calibra el rango', () => {
  const v = caminata(500);
  const b = backtestProyeccion(v);
  assert.ok(b.pruebas >= 70);
  assert.ok(b.errorIgualPct > 0 && b.errorMedioPct > 0);
  assert.ok(MODELOS.includes(b.modelo));
  assert.equal(b.errorPorModelo.length, MODELOS.length);
  assert.ok(b.cuantiles && b.cuantiles.bajo <= 0 && b.cuantiles.alto >= 0);
  assert.equal(b.residuos.length, b.pruebas);
  // En una caminata aleatoria el rango de 80% debe atinarle cerca de 8 de cada 10 veces
  assert.ok(b.pruebasRango >= 40);
  assert.ok(b.coberturaRango >= 0.6 && b.coberturaRango <= 0.97, `cobertura ${b.coberturaRango}`);
});

test('proyeccionCompleta: probabilidad de subir, IV solo con resultados en las 2 semanas', () => {
  const v = caminata(500);
  const sinRes = proyeccionCompleta(v, undefined, { ivAnual: 0.9, diasAResultados: 40 });
  assert.equal(sinRes.volFuente, 'HV20');
  assert.equal(sinRes.resultadosEnVentana, false);
  assert.ok(sinRes.probSubir >= 0 && sinRes.probSubir <= 1);
  assert.equal(sinRes.velas.length, VELAS_PROYECCION);
  const conRes = proyeccionCompleta(v, undefined, { ivAnual: 0.9, diasAResultados: 6 });
  assert.equal(conRes.volFuente, 'IV');
  assert.ok(Math.abs(conRes.volDiaria - 0.9 / Math.sqrt(252)) < 1e-12);
  const finA = sinRes.velas.at(-1);
  const finB = conRes.velas.at(-1);
  assert.ok(finB.alto - finB.bajo > finA.alto - finA.bajo, 'con reporte de resultados el rango es más ancho');
  // IV más baja que la HV: se queda la HV (no se angosta el rango)
  assert.equal(proyeccionCompleta(v, undefined, { ivAnual: 0.01, diasAResultados: 3 }).volFuente, 'HV20');
  // Una acción que sube fuerte y parejo: más probable terminar arriba
  const arriba = proyeccionCompleta(caminata(500, 11, 0.01));
  assert.ok(arriba.probSubir > 0.5, `prob ${arriba.probSubir}`);
});

