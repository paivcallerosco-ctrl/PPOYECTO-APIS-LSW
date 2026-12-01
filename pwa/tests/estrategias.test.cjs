// Pruebas de la lógica de la PWA (sin navegador): selección de contratos de la cadena real, construcción de cada
// estrategia, lo que se manda a guardar (body) por estrategia, calendario, liquidez y calidad financiera.
// La lógica TypeScript de src/lib se compila a .test-build con tsconfig.test.json. Correr con: npm test (en pwa/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { contratoPorDelta, contratoPorStrike, construirPlan, varianteRatio, nivelVol } = require('../.test-build/lib/strategies.js');
const { cuerpoParaGuardar } = require('../.test-build/lib/cuerpos.js');
const { analizar, eventosCalendario, calidadFinanciera, calidadLiquidez, historia2a } = require('../.test-build/lib/analisis.js');
const { overrideDeBody, filaDeRecomendacion, filasDeEmpresa, filasDeUniverso } = require('../.test-build/lib/recomendador.js');
const { evaluar, configInicial } = require('../.test-build/lib/cores.js');
const { vencimientos, diasEntre } = require('../.test-build/lib/dates.js');
const { blackScholes } = require('../.test-build/lib/quant.js');
const { mapaConRespaldo } = require('../.test-build/lib/mapaConRespaldo.js');

// ---------- datos de prueba: cadena "real" armada con Black-Scholes (S=100, IV 30%) con bid/ask alrededor ----------
const HOY = '2026-11-13';
const S = 100;
const IV = 0.3;
const venc = vencimientos(HOY);
const cadenaDe = (vence, strikes, { sinCotizar = [] } = {}) => {
  const T = diasEntre(HOY, vence) / 365;
  const out = [];
  for (const K of strikes) {
    for (const tipo of ['CALL', 'PUT']) {
      const r = blackScholes(tipo, S, K, T, IV);
      const sin = sinCotizar.includes(K);
      out.push({
        occ: `TEST${vence.slice(2).replace(/-/g, '')}${tipo[0]}${String(K * 1000).padStart(8, '0')}`,
        tipo, strike: K, vence, bid: sin ? 0 : Math.max(0.01, r.precio - 0.05), ask: sin ? 0 : r.precio + 0.05, prima: sin ? null : r.precio, volumen: 10,
        iv: IV, delta: r.delta, gamma: r.gamma, theta: r.theta, vega: r.vega,
      });
    }
  }
  return out;
};
const STRIKES = Array.from({ length: 41 }, (_, i) => 60 + i * 2.5); // 60 … 160
const mensual25 = venc.mensuales.find((v) => diasEntre(HOY, v) >= 25);
const mensual45 = venc.mensuales.find((v) => diasEntre(HOY, v) >= 45);

// 120 velas con tendencia suave para tener indicadores
const velas = Array.from({ length: 120 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 4, 1) + i * 86400000 * 1.4);
  const c = 90 + i * 0.08 + Math.sin(i / 5) * 2;
  return { fecha: d.toISOString().slice(0, 10), o: c - 0.3, h: c + 1, l: c - 1, c, v: 2e6 };
});
velas[velas.length - 1] = { ...velas[velas.length - 1], fecha: HOY, c: S, o: 99.5, h: 101, l: 99 };

const datos = (extra = {}) => ({
  perfil: { ticker: 'TEST', nombre: 'Prueba S.A.', sector: 'PRUEBA' },
  velas, noticias: [],
  iv: { iv: IV, vencimiento: mensual25, contratos: 4, spread: 0.02, diasHistoria: 3, ivRank: null, ivPercentil: null },
  calendario: { dividendoProximo: null, dividendoUltimo: null, opex: [mensual25, mensual45], fomc: ['2026-12-09'], resultados: null },
  actividad: null, financiero: null, financieroError: null,
  cadenas: { [mensual25]: cadenaDe(mensual25, STRIKES), [mensual45]: cadenaDe(mensual45, STRIKES), [venc.leaps]: cadenaDe(venc.leaps, STRIKES) },
  ...extra,
});

// ---------- selección de contratos ----------
test('contratoPorDelta: elige el strike LISTADO con |delta| más cercano al objetivo', () => {
  const cad = cadenaDe(mensual25, STRIKES);
  const c = contratoPorDelta(cad, 'PUT', 0.3);
  assert.ok(STRIKES.includes(c.strike));
  for (const otro of cad.filter((x) => x.tipo === 'PUT')) {
    assert.ok(Math.abs(Math.abs(c.delta) - 0.3) <= Math.abs(Math.abs(otro.delta) - 0.3) + 1e-12);
  }
});

test('contratoPorDelta: respeta el filtro, el mínimo de delta y salta contratos sin cotización', () => {
  const cad = cadenaDe(venc.leaps, STRIKES, { sinCotizar: [80] });
  const leaps = contratoPorDelta(cad, 'CALL', 0.8, () => true, 0.8);
  assert.ok(leaps.delta >= 0.8, 'la LEAPS debe tener Δ ≥ 0.80');
  assert.notEqual(leaps.strike, 80, 'el strike sin bid/ask no se elige');
  const arriba = contratoPorDelta(cad, 'CALL', 0.9, (c) => c.strike > 120);
  assert.ok(arriba.strike > 120);
  assert.equal(contratoPorDelta([], 'CALL', 0.5), null);
});

test('contratoPorStrike: solo el strike exacto con cotización', () => {
  const cad = cadenaDe(mensual25, STRIKES, { sinCotizar: [105] });
  assert.equal(contratoPorStrike(cad, 'CALL', 102.5).strike, 102.5);
  assert.equal(contratoPorStrike(cad, 'CALL', 101), null); // no existe
  assert.equal(contratoPorStrike(cad, 'CALL', 105), null); // sin cotización
});

// ---------- estrategias con la cadena real ----------
test('Wheel: put vendida Δ≈0.30 debajo del precio, con prima de la cadena', () => {
  const a = analizar(datos());
  const p = construirPlan(a, 'wheel');
  const put = p.piernas[0];
  assert.equal(put.tipo, 'PUT');
  assert.equal(put.accion, 'VENTA');
  assert.ok(put.strike < S);
  assert.ok(put.cotizada);
  assert.ok(Math.abs(Math.abs(put.delta) - 0.3) < 0.08);
  assert.equal(p.cotizado, true);
  assert.deepEqual(p.faltanCadenas, []);
  // breakeven de la put = K − prima
  assert.ok(Math.abs(p.breakevens[0] - (put.strike - put.prima)) < 0.05);
});

test('PMCC: LEAPS Δ ≥ 0.80 a más de un año y call corta arriba que vence antes', () => {
  const p = construirPlan(analizar(datos()), 'pmcc');
  const larga = p.piernas.find((x) => x.accion === 'COMPRA');
  const corta = p.piernas.find((x) => x.accion === 'VENTA');
  assert.ok(larga.delta >= 0.8);
  assert.ok(diasEntre(HOY, larga.vence) > 365);
  assert.ok(corta.strike > larga.strike);
  assert.ok(corta.vence < larga.vence);
  assert.equal(p.cotizado, true);
});

test('Ratio/Backspread: K1 < K2, 1×2, y la variante sale de la volatilidad', () => {
  for (const iv of [0.2, 0.45]) {
    const a = analizar(datos({ iv: { iv, vencimiento: mensual25, contratos: 4, spread: 0.02, diasHistoria: 0, ivRank: null, ivPercentil: null } }));
    const p = construirPlan(a, 'ratio_backspread');
    const p1 = p.piernas.find((x) => x.cantidad === 1);
    const p2 = p.piernas.find((x) => x.cantidad === 2);
    assert.ok(p1.strike < p2.strike);
    assert.equal(p.variante, varianteRatio(a));
    if (p.variante === 'RATIO') { assert.equal(p1.accion, 'COMPRA'); assert.equal(p2.accion, 'VENTA'); }
    else { assert.equal(p1.accion, 'VENTA'); assert.equal(p2.accion, 'COMPRA'); }
  }
});

test('IV Rank real (con historia) manda sobre IV/HV para decidir qué tan caras están las opciones', () => {
  const a = analizar(datos({ iv: { iv: IV, vencimiento: mensual25, contratos: 4, spread: 0.02, diasHistoria: 30, ivRank: 80, ivPercentil: 85 } }));
  assert.equal(nivelVol(a), 80);
  assert.equal(varianteRatio(a), 'RATIO');
});

test('Gamma: straddle (call y put en el mismo strike) y cobertura en acciones delta-neutral', () => {
  const p = construirPlan(analizar(datos()), 'gamma_scalping');
  const call = p.piernas.find((x) => x.tipo === 'CALL');
  const put = p.piernas.find((x) => x.tipo === 'PUT');
  assert.equal(call.strike, put.strike);
  const deltaOpc = call.delta + put.delta;
  assert.equal(p.accionesCobertura, -Math.round(deltaOpc * 100));
});

test('sin la cadena de un vencimiento: patas sin cotización y se pide esa cadena', () => {
  const d = datos();
  delete d.cadenas[mensual25];
  const p = construirPlan(analizar(d), 'wheel');
  assert.equal(p.cotizado, false);
  assert.deepEqual(p.faltanCadenas, [mensual25]);
  assert.equal(p.piernas[0].cotizada, false);
});

test('strike escrito a mano que no existe en la cadena → sin cotización (no se inventa)', () => {
  const p = construirPlan(analizar(datos()), 'wheel', { strikePrincipal: 91.3 });
  assert.equal(p.piernas[0].strike, 91.3);
  assert.equal(p.cotizado, false);
});

// ---------- lo que se manda a guardar (mismos campos que el backend) ----------
test('body de Wheel', () => {
  const p = construirPlan(analizar(datos()), 'wheel', { contratos: 2 });
  const c = cuerpoParaGuardar(p);
  assert.equal(c.ok, true);
  assert.deepEqual(Object.keys(c.body).sort(), ['contratos', 'fecha_vencimiento', 'prima_cobrada', 'strike', 'ticker', 'tipo_operacion']);
  assert.equal(c.body.tipo_operacion, 'CASH_SECURED_PUT');
  assert.equal(c.body.contratos, 2);
  assert.equal(c.body.strike, p.piernas[0].strike);
});

test('body de PMCC', () => {
  const p = construirPlan(analizar(datos()), 'pmcc');
  const c = cuerpoParaGuardar(p);
  assert.equal(c.ok, true);
  for (const k of ['ticker', 'precio_subyacente', 'k_leaps', 'k_short', 'fecha_leaps', 'fecha_short', 'prima_leaps', 'prima_short', 'volatilidad', 'tasa_libre_riesgo']) assert.ok(k in c.body, k);
  assert.ok(c.body.k_short > c.body.k_leaps);
  assert.ok(c.body.fecha_short < c.body.fecha_leaps);
});

test('body de Ratio/Backspread con primas y símbolos OCC reales', () => {
  const p = construirPlan(analizar(datos()), 'ratio_backspread');
  const c = cuerpoParaGuardar(p);
  assert.equal(c.ok, true);
  assert.equal(c.body.tipo, 'CALL');
  assert.deepEqual(c.body.ratio, { corto: 1, largo: 2 });
  assert.ok(c.body.k1 < c.body.k2);
  assert.ok(c.body.primas.k1 > c.body.primas.k2, 'la call más cercana al dinero vale más');
  assert.match(c.body.simbolos_occ.k1, /^TEST\d{6}C\d{8}$/);
  assert.ok(['RATIO', 'BACKSPREAD'].includes(c.body.variante));
});

test('body de Gamma Scalping con primas de mercado (sin ellas el backend no la ejecuta)', () => {
  const p = construirPlan(analizar(datos()), 'gamma_scalping', { contratos: 3 });
  const c = cuerpoParaGuardar(p);
  assert.equal(c.ok, true);
  assert.equal(c.body.estructura, 'STRADDLE');
  assert.equal(c.body.accion_inicial, 'COMPRA');
  assert.equal(c.body.cantidad_contratos, 3);
  assert.ok(c.body.primas.call > 0 && c.body.primas.put > 0);
  assert.ok(c.body.mercado.precio_subyacente > 0);
});

test('no se arma el body si alguna pata no tiene cotización', () => {
  const p = construirPlan(analizar(datos()), 'wheel', { strikePrincipal: 91.3 });
  const c = cuerpoParaGuardar(p);
  assert.equal(c.ok, false);
  assert.match(c.motivo, /Sin cotización/);
});

// ---------- calendario, liquidez, financiero y cores sin datos ----------
test('calendario real: OpEx, FOMC, ex-dividendo y resultados solo si vienen', () => {
  const ev = eventosCalendario({ opex: ['2026-11-20', '2026-12-18'], fomc: ['2026-12-09'], dividendoProximo: { exDividendo: '2026-12-12', pago: null, monto: 0.235 }, dividendoUltimo: null, resultados: null }, HOY);
  assert.deepEqual(ev.map((e) => e.tipo), ['OPEX', 'FOMC', 'EX_DIVIDENDO', 'OPEX']);
  assert.ok(!ev.some((e) => e.tipo === 'RESULTADOS'));
  assert.deepEqual(eventosCalendario(null, HOY), []);
});

test('calidad financiera solo con lo que exista; null sin datos', () => {
  assert.equal(calidadFinanciera(null), null);
  const q = calidadFinanciera({ altmanZ: 5, piotroski: 9, piotroskiEvaluados: 9, pe: 20, deudaEbitda: 1, capMercado: 1, altmanZona: 'SEGURA', crecIngresos: 0, margenOperativo: 0.1, fechaReporte: '2026-01-31' });
  assert.equal(Math.round(q), 100);
  const soloPio = calidadFinanciera({ altmanZ: null, piotroski: 3, piotroskiEvaluados: 6, pe: null, deudaEbitda: null, capMercado: null, altmanZona: null, crecIngresos: null, margenOperativo: null, fechaReporte: '2026-01-31' });
  assert.equal(soloPio, 50);
});

test('liquidez usa open interest solo si llegó', () => {
  const sin = calidadLiquidez(1000, 0.02, null);
  const con = calidadLiquidez(1000, 0.02, 2e6);
  assert.ok(sin > 0 && con > 0 && sin !== con);
});

test('cores sin datos (financiero, actividad, historia) no cuentan en la compatibilidad', () => {
  const a = analizar(datos());
  const ev = evaluar(a, 'wheel', configInicial());
  const sinDatos = ev.puntajes.filter((p) => p.sinDatos).map((p) => p.id).sort();
  assert.deepEqual(sinDatos, ['actividad', 'financiero', 'historia']); // 120 días: no hay 2 años
  const pesos = configInicial();
  const esperado = ev.puntajes.filter((p) => !p.sinDatos).reduce((s, p) => s + pesos[p.id].peso, 0);
  assert.equal(ev.sumaPesos, esperado);
});

test('veto de Altman Z con datos reales de la SEC', () => {
  const a = analizar(datos({ financiero: { altmanZ: 1.2, altmanZona: 'RIESGO', piotroski: 3, piotroskiEvaluados: 9, pe: 12, deudaEbitda: 4, capMercado: 1e9, crecIngresos: -0.1, margenOperativo: 0.02, fechaReporte: '2026-01-31' } }));
  const ev = evaluar(a, 'wheel', configInicial());
  assert.equal(ev.estado, 'BLOQUEADA');
  assert.ok(ev.vetos.some((v) => /Altman Z 1.20/.test(v)));
});

test('PMCC: la corta cumple K_corta − K_LEAPS > débito neto cuando la cadena lo permite', () => {
  const p = construirPlan(analizar(datos()), 'pmcc');
  const larga = p.piernas.find((x) => x.accion === 'COMPRA');
  const corta = p.piernas.find((x) => x.accion === 'VENTA');
  assert.ok(corta.strike - larga.strike > larga.prima - corta.prima, `ancho ${corta.strike - larga.strike} vs débito ${larga.prima - corta.prima}`);
  const ev = evaluar(analizar(datos()), 'pmcc', configInicial());
  assert.ok(!ev.vetos.some((v) => /no supera el débito/.test(v)));
});

// ---------- historia de 2 años ----------
test('historia 2 años: null con menos de 400 días; rendimiento, peor caída y días sobre el promedio de 200', () => {
  assert.equal(historia2a(Array(399).fill(100)), null);
  // sube de 100 a 200 en 250 días, cae a 120 (−40%) y se recupera a 180
  const c = [];
  for (let i = 0; i < 250; i++) c.push(100 + (100 * i) / 249);
  for (let i = 1; i <= 50; i++) c.push(200 - (80 * i) / 50);
  for (let i = 1; i <= 200; i++) c.push(120 + (60 * i) / 200);
  const h = historia2a(c);
  assert.ok(Math.abs(h.rendimiento - 0.8) < 1e-9);
  assert.ok(Math.abs(h.caidaMax + 0.4) < 1e-9);
  assert.ok(h.diasSobreSma200 > 0 && h.diasSobreSma200 < 1);
  assert.equal(h.dias, 500);
  assert.ok(h.hv2a > 0);
});

test('core Historia 2 años: con 2 años de datos califica; PMCC se veta si en 2 años bajó (regla del recomendador)', () => {
  // 500 velas que BAJAN de 150 a 100
  const v = Array.from({ length: 500 }, (_, i) => {
    const c = 150 - (50 * i) / 499;
    return { fecha: new Date(Date.UTC(2024, 10, 15) + i * 86400000 * 1.45).toISOString().slice(0, 10), o: c, h: c + 1, l: c - 1, c, v: 2e6 };
  });
  v[499] = { ...v[499], fecha: HOY };
  const a = analizar(datos({ velas: v }));
  assert.ok(a.historia && a.historia.rendimiento < 0);
  const ev = evaluar(a, 'pmcc', configInicial());
  assert.ok(ev.vetos.some((x) => /en 2 años no subió/.test(x)));
  const h = ev.puntajes.find((p) => p.id === 'historia');
  assert.ok(!h.sinDatos && h.sub < 40, `sub ${h.sub}`);
});

// ---------- contrato del recomendador del backend ----------
test('overrideDeBody: cada estrategia toma EXACTAMENTE los strikes y vencimientos del recomendador', () => {
  assert.deepEqual(overrideDeBody('wheel', { strike: 122.5, fecha_vencimiento: '2026-12-24' }), { vence: '2026-12-24', strikePrincipal: 122.5 });
  assert.deepEqual(overrideDeBody('pmcc', { k_leaps: 100, k_short: 135, fecha_leaps: '2027-12-17', fecha_short: '2026-12-18' }),
    { vence: '2026-12-18', venceLargo: '2027-12-17', strikePrincipal: 135, strikeSecundario: 100 });
  assert.deepEqual(overrideDeBody('ratio_backspread', { variante: 'backspread', k1: 345, k2: 365, mercado: { fecha_vencimiento: '2026-12-31' } }),
    { vence: '2026-12-31', strikePrincipal: 365, strikeSecundario: 345, variante: 'BACKSPREAD' });
  assert.deepEqual(overrideDeBody('gamma_scalping', { strike: 95, fecha_vencimiento: '2026-12-18' }), { vence: '2026-12-18', strikePrincipal: 95 });
  assert.equal(overrideDeBody('pmcc', { k_leaps: 100 }), null); // incompleto: no se inventa
  assert.equal(overrideDeBody('wheel', null), null);
});

test('plan con el contrato del recomendador: misma LEAPS, misma corta y misma variante', () => {
  const ov = overrideDeBody('pmcc', { k_leaps: 80, k_short: 115, fecha_leaps: venc.leaps, fecha_short: mensual25 });
  const p = construirPlan(analizar(datos()), 'pmcc', ov);
  const larga = p.piernas.find((x) => x.accion === 'COMPRA');
  const corta = p.piernas.find((x) => x.accion === 'VENTA');
  assert.equal(larga.strike, 80);
  assert.equal(larga.vence, venc.leaps);
  assert.equal(corta.strike, 115);
  assert.equal(corta.vence, mensual25);
  assert.equal(p.cotizado, true);
  const r = construirPlan(analizar(datos()), 'ratio_backspread', { vence: mensual45, strikePrincipal: 110, strikeSecundario: 100, variante: 'RATIO' });
  assert.equal(r.variante, 'RATIO');
  assert.deepEqual(r.piernas.map((x) => [x.accion, x.strike, x.cantidad]), [['COMPRA', 100, 1], ['VENTA', 110, 2]]);
});

test('filas: modo empresa (aptas con contrato, no aptas con su motivo) y modo universo', () => {
  const r = {
    estrategias_aptas: [{ estrategia: 'wheel', detalle: [{ ticker: 'WMT', motivo: 'Put 120', body_para_guardar: { strike: 120, fecha_vencimiento: '2026-12-18' } }] }],
    estrategias_no_aptas: [{ estrategia: 'gamma_scalping', motivos: ['HV no supera la IV.'] }],
  };
  const f = filasDeEmpresa(r, 'WMT');
  assert.equal(f.length, 2);
  assert.ok(f.find((x) => x.estrategia === 'wheel').override);
  const g = f.find((x) => x.estrategia === 'gamma_scalping');
  assert.equal(g.override, null);
  assert.equal(g.motivo, 'HV no supera la IV.');
  const u = filasDeUniverso({ pmcc: { empresas: [{ ticker: 'KO', body_para_guardar: { k_leaps: 87.5, k_short: 105, fecha_leaps: '2027-12-17', fecha_short: '2026-12-18' } }], descartadas: [{ ticker: 'NVDA', motivo: 'En 2 años no subió.' }] } }, ['pmcc']);
  assert.deepEqual(u.filas.map((x) => x.ticker), ['KO']);
  assert.deepEqual(u.descartadas.map((x) => [x.ticker, x.motivo]), [['NVDA', 'En 2 años no subió.']]);
  assert.equal(filaDeRecomendacion('wheel', { ticker: 'x' }).override, null);
});

test('importancias de los cores: suman 100 (30 gráfica · 40 empresa · 30 opción) y cada una trae su razón', () => {
  const { CORES } = require('../.test-build/lib/cores.js');
  const suma = (g) => CORES.filter((c) => !g || c.grupo === g).reduce((s, c) => s + c.pesoBase, 0);
  assert.equal(suma(), 100);
  assert.equal(suma('GRAFICA'), 30);
  assert.equal(suma('EMPRESA'), 40);
  assert.equal(suma('OPCION'), 30);
  assert.ok(CORES.every((c) => typeof c.razonPeso === 'string' && c.razonPeso.length > 20));
});

// ---------- acierto vs error ----------
test('acierto vs error: Monte Carlo y backtest suman 100% y salen de los mismos conteos', () => {
  const { aciertoMonteCarlo, aciertoBacktest, textoAcierto } = require('../.test-build/lib/acierto.js');
  const ev = evaluar(analizar(datos()), 'wheel', configInicial());
  const mc = aciertoMonteCarlo(ev.mc);
  assert.ok(Math.abs(mc.acierto + mc.error - 1) < 1e-12);
  assert.equal(mc.ganadoras, ev.mc.ganadoras);
  assert.equal(mc.total, 4000);
  const bt = aciertoBacktest(ev.backtest);
  assert.ok(bt && Math.abs(bt.acierto + bt.error - 1) < 1e-12);
  assert.equal(bt.total, ev.backtest.operaciones);
  assert.equal(aciertoBacktest({ operaciones: 0, ganadoras: 0, acierto: 0, diasHabiles: 20 }), null);
  assert.equal(textoAcierto({ acierto: 0.715, error: 0.285, ganadoras: 2860, total: 4000 }), '71.5% acierto · 28.5% error');
});

test('cores: sin mínimo de cores; con UNO solo activo la calificación es la de ese core', () => {
  const cfg = configInicial();
  for (const k of Object.keys(cfg)) cfg[k] = { ...cfg[k], activo: k === 'volatilidad' };
  const ev = evaluar(analizar(datos()), 'wheel', cfg);
  const vol = ev.puntajes.find((p) => p.id === 'volatilidad');
  assert.equal(ev.sumaPesos, cfg.volatilidad.peso);
  assert.ok(Math.abs(ev.compatibilidad - vol.sub) < 1e-9);
});

test('cores: con 0 activos no truena (calificación 0) y los vetos siguen aplicando', () => {
  const cfg = configInicial();
  for (const k of Object.keys(cfg)) cfg[k] = { ...cfg[k], activo: false };
  const ev = evaluar(analizar(datos()), 'wheel', cfg);
  assert.equal(ev.sumaPesos, 0);
  assert.equal(ev.compatibilidad, 0);
  assert.ok(Number.isFinite(ev.mc.probabilidad));
});

test('contrato en palabras (sin claves +C / −C)', () => {
  const { contratoEnPalabras, pataEnPalabras } = require('../.test-build/lib/contrato.js');
  const ov = overrideDeBody('pmcc', { k_leaps: 87.5, k_short: 105, fecha_leaps: '2027-12-17', fecha_short: '2026-12-18' });
  const p = construirPlan(analizar(datos()), 'pmcc', ov);
  assert.equal(contratoEnPalabras(p), 'Compra call 87.5 (vence 17 dic 2027) · Vende call 105 (vence 18 dic)');
  const r = construirPlan(analizar(datos()), 'ratio_backspread', { vence: mensual45, strikePrincipal: 110, strikeSecundario: 100, variante: 'RATIO' });
  assert.match(contratoEnPalabras(r), /^Compra call 100 \(vence .+\) · Vende 2 calls 110 \(vence .+\)$/);
  assert.equal(pataEnPalabras({ accion: 'VENTA', tipo: 'PUT', strike: 122.5, cantidad: 1, vence: '2026-12-24' }, HOY), 'Vende put 122.5 (vence 24 dic)');
  assert.equal(pataEnPalabras({ accion: 'VENTA', tipo: 'ACCION', strike: 100, cantidad: 13, vence: '' }, HOY), 'Vende 13 acciones');
  assert.doesNotMatch(contratoEnPalabras(p), /[+−]C/);
});


const { ordenarNoticias, fechaNoticia } = require('../.test-build/lib/noticiasOrden.js');
const { esperarAbortable } = require('../.test-build/lib/esperarAbortable.js');

test('noticias del mismo día se ordenan por hora de publicación y no por el orden de llegada', () => {
  const lista = [
    { fecha: '2026-11-17', publicada_en: '2026-11-17T08:00:00Z', titular: 'vieja' },
    { fecha: '2026-11-17', publicada_en: '2026-11-17T17:30:00Z', titular: 'nueva' },
  ];
  assert.deepEqual(ordenarNoticias(lista).map((n) => n.titular), ['nueva', 'vieja']);
  assert.ok(fechaNoticia(lista[1]).includes('2026'));
});

test('una espera de reintento cancelada deja de esperar', async () => {
  const ctrl = new AbortController();
  const inicio = Date.now();
  const promesa = esperarAbortable(5000, ctrl.signal);
  ctrl.abort();
  await assert.rejects(promesa, (error) => error.name === 'AbortError');
  assert.ok(Date.now() - inicio < 500, 'No debe continuar con reintentos tras cambiar de empresa');
});

test('una petición ya cancelada no inicia la espera', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(esperarAbortable(5000, ctrl.signal), (error) => error.name === 'AbortError');
});

// ---------- resiliencia del mapa Alpaca → Webull ----------
test('mapa: si Alpaca rechaza datos, utiliza Webull y deja visible el motivo y la fuente', async () => {
  const pedidos = [];
  const r = await mapaConRespaldo(async (broker) => {
    pedidos.push(broker);
    if (broker === 'alpaca') throw new Error('HTTP 401 de Alpaca');
    return { broker: 'webull', fuente: 'Webull SIMULADO', total: 104 };
  });
  assert.deepEqual(pedidos, ['alpaca', 'webull']);
  assert.equal(r.broker, 'webull');
  assert.match(r.aviso_proveedor, /HTTP 401.*SIMULADO/);
});

test('mapa: una cancelación no realiza peticiones adicionales a Webull', async () => {
  const pedidos = [];
  await assert.rejects(mapaConRespaldo(async (broker) => {
    pedidos.push(broker);
    const e = new Error('Cancelada'); e.name = 'AbortError'; throw e;
  }), /Cancelada/);
  assert.deepEqual(pedidos, ['alpaca']);
});

test('mapa: si ambos brokers fallan, incluye los dos errores en vez de simular un mapa', async () => {
  await assert.rejects(mapaConRespaldo(async (broker) => {
    throw new Error(broker === 'alpaca' ? '401' : '503');
  }), /Alpaca: 401.*Webull: 503/);
});

test('cores: con todos apagados la estrategia no queda NO_RECOMENDADA por compatibilidad 0', () => {
  const a = analizar(datos());
  const apagados = Object.fromEntries(Object.entries(configInicial()).map(([k, c]) => [k, { ...c, activo: false }]));
  for (const id of ['wheel', 'pmcc', 'gamma_scalping']) {
    const e = evaluar(a, id, apagados);
    assert.equal(e.sinCores, true);
    assert.deepEqual(e.coresActivos, []);
    if (!e.vetos.length) assert.ok(['OPERABLE', 'VIGILAR'].includes(e.estado), `${id}: ${e.estado}`);
    assert.equal(e.estado === 'OPERABLE', !e.vetos.length && e.mc.probabilidad >= 0.5);
  }
  // Con cores encendidos sigue igual que antes
  const e = evaluar(a, 'wheel', configInicial());
  assert.equal(e.sinCores, false);
  assert.ok(e.coresActivos.length > 0);
});

test('Ratio: los cores y el veto califican la variante DEL CONTRATO, no la que calcula la pantalla', () => {
  for (const iv of [0.05, 0.9]) {
    const a = analizar(datos({ iv: { iv, vencimiento: mensual25, contratos: 4, spread: 0.02, diasHistoria: 0, ivRank: null, ivPercentil: null } }));
    // Un RATIO 1×2 (call descubierta) siempre se veta, aunque la pantalla por su cuenta diría BACKSPREAD
    const r = evaluar(a, 'ratio_backspread', configInicial(), { variante: 'RATIO' });
    assert.equal(r.plan.maxPerdida, 'ILIMITADA');
    assert.equal(r.estado, 'BLOQUEADA', `iv ${iv}: ${r.estado}`);
    assert.match(r.vetos.join(' '), /descubierta/);
    // Un BACKSPREAD nunca lleva ese veto
    const b = evaluar(a, 'ratio_backspread', configInicial(), { variante: 'BACKSPREAD' });
    assert.ok(!b.vetos.some((x) => /descubierta/.test(x)));
    assert.match(b.puntajes.find((p) => p.id === 'volatilidad').razon, /BACKSPREAD/);
  }
});
