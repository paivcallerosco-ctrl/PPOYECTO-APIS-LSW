// Pruebas de los datos de empresa del screener: calendario, actividad inusual de opciones, financiero (SEC) y
// volatilidad / IV Rank. No llaman a Alpaca ni a la SEC: las respuestas se reemplazan con stubs y el financiero usa
// un recorte REAL de los reportes 10-K de Walmart (tests/fixtures/sec-companyfacts-wmt.json, bajado de data.sec.gov).
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as datos from '../src/api/v2/services/brokers/alpaca.datos.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import {
    tercerViernes, proximosOpex, proximasFomc, resumirDividendos, obtenerCalendario, FOMC,
} from '../src/api/v2/services/calendario.service.js';
import { calcularActividad, obtenerActividad } from '../src/api/v2/services/actividadOpciones.service.js';
import {
    serieAnual, extraerAnuales, piotroski, altmanZ, calcularMetricas, obtenerFinanciero,
} from '../src/api/v2/services/financiero.service.js';
import {
    ivEnElDinero, calcularIvRank, mensualesCercanos30, MIN_DIAS_RANK, registrarVarios, obtenerVolatilidad,
} from '../src/api/v2/services/volatilidad.service.js';

const esBoom = (codigo) => (e) => e.isBoom && e.output.statusCode === codigo;

// ---------- calendario ----------
test('tercer viernes: noviembre y diciembre de 2026', () => {
    assert.equal(tercerViernes(2026, 10), '2026-11-20');
    assert.equal(tercerViernes(2026, 11), '2026-12-18');
    assert.equal(tercerViernes(2027, 0), '2027-01-15');
});

test('próximos 3 vencimientos mensuales desde el 14-nov-2026 (cruza de año)', () => {
    assert.deepEqual(proximosOpex('2026-11-14', 3), ['2026-11-20', '2026-12-18', '2027-01-15']);
    assert.deepEqual(proximosOpex('2026-11-20', 1), ['2026-11-20']); // el día del vencimiento cuenta
});

test('FOMC: solo fechas oficiales dentro de la ventana', () => {
    assert.ok(FOMC.every((f) => /^2026-\d\d-\d\d$/.test(f)));
    assert.deepEqual(proximasFomc('2026-11-14', 120), ['2026-12-09']);
    assert.deepEqual(proximasFomc('2026-12-10', 120), []);
});

test('dividendos: separa el próximo ex-dividendo del último pagado', () => {
    const lista = [
        { ex_date: '2026-08-15', payable_date: '2026-09-02', rate: 0.235 },
        { ex_date: '2026-12-12', payable_date: '2027-01-05', rate: 0.235, record_date: '2026-12-12' },
        { ex_date: '2026-05-09', rate: 0.235 },
        { rate: 1 }, // sin ex_date: se ignora
    ];
    const r = resumirDividendos(lista, '2026-11-14');
    assert.equal(r.proximo.ex_dividendo, '2026-12-12');
    assert.equal(r.proximo.monto, 0.235);
    assert.equal(r.ultimo.ex_dividendo, '2026-08-15');
    assert.deepEqual(resumirDividendos([], '2026-11-14'), { proximo: null, ultimo: null });
});

test('calendario: 400 sin ticker o con ticker inválido', async () => {
    await assert.rejects(obtenerCalendario({}), esBoom(400));
    await assert.rejects(obtenerCalendario({ ticker: '1ABC' }), esBoom(400));
});

test('calendario completo con Alpaca simulado y sin llave de Finnhub (resultados = null)', async (t) => {
    const antes = process.env.FINNHUB_API_KEY;
    delete process.env.FINNHUB_API_KEY;
    t.mock.method(datos, 'obtenerDividendos', async () => [{ ex_date: '2026-12-12', payable_date: '2027-01-05', rate: 0.235 }]);
    const r = await obtenerCalendario({ ticker: 'wmt' }, new Date('2026-11-14T15:00:00Z'));
    assert.equal(r.ticker, 'WMT');
    assert.equal(r.dividendos.proximo.ex_dividendo, '2026-12-12');
    assert.deepEqual(r.opex, ['2026-11-20', '2026-12-18', '2027-01-15']);
    assert.deepEqual(r.fomc, ['2026-12-09']);
    assert.equal(r.resultados, null);
    if (antes !== undefined) process.env.FINNHUB_API_KEY = antes;
});

// ---------- actividad inusual ----------
test('actividad: volumen/OI, umbrales y resumen de calls y puts', () => {
    const r = calcularActividad([
        { occ: 'A', tipo: 'CALL', strike: 130, volumen: 900, open_interest: 300, prima: 4 }, // 3×: inusual
        { occ: 'B', tipo: 'CALL', strike: 135, volumen: 50, open_interest: 10, prima: 2 }, // 5× pero < 100: no
        { occ: 'C', tipo: 'PUT', strike: 125, volumen: 200, open_interest: 1000, prima: 3 }, // 0.2×: no
        { occ: 'D', tipo: 'PUT', strike: 120, volumen: 150, open_interest: 0, prima: 1 }, // sin OI: no se puede comparar
    ]);
    assert.equal(r.volumen_calls, 950);
    assert.equal(r.volumen_puts, 350);
    assert.equal(r.open_interest_calls, 310);
    assert.equal(r.put_call_volumen, 0.37);
    assert.deepEqual(r.inusuales.map((c) => c.occ), ['A']);
    assert.equal(r.inusuales[0].ratio, 3);
    assert.equal(r.inusuales[0].prima_total, 360000);
    assert.equal(r.sin_open_interest, 1);
    // la razón principal siempre dice cuántas veces el open interest
    assert.deepEqual(r.inusuales[0].razones, ['volumen 3.0× el open interest']);
});

test('actividad: razones de cada contrato inusual (ratio fuerte, vs promedio, bloque, prima grande, vence pronto)', () => {
    const relleno = Array.from({ length: 20 }, (_, i) => ({ occ: `R${i}`, tipo: 'CALL', strike: 100 + i, fecha_vencimiento: '2027-01-15', volumen: 50, open_interest: 5000, prima: 1 }));
    const r = calcularActividad([
        ...relleno,
        { occ: 'GRANDE', tipo: 'CALL', strike: 150, fecha_vencimiento: '2026-11-20', volumen: 2000, open_interest: 250, prima: 6 },
        { occ: 'CHICO', tipo: 'PUT', strike: 90, fecha_vencimiento: '2027-01-15', volumen: 120, open_interest: 100, prima: 0.5 },
    ], '2026-11-17');
    const grande = r.inusuales.find((c) => c.occ === 'GRANDE');
    assert.equal(grande.razones[0], 'volumen 8.0× el open interest');
    assert.ok(grande.razones.includes('muy por encima de lo abierto (≥ 5×)'));
    assert.ok(grande.razones.some((x) => x.startsWith('volumen alto vs promedio de la cadena')));
    assert.ok(grande.razones.includes('volumen grande: 2,000 contratos en el día'));
    // cada razón trae su fuente: la base (volumen > OI) es convención del mercado; los cortes son del equipo
    assert.deepEqual(grande.razones_detalle.map((r) => r.fuente), ['ESTANDAR', 'EQUIPO', 'EQUIPO', 'EQUIPO', 'EQUIPO', 'EQUIPO']);
    assert.ok(grande.razones_detalle.every((r) => r.regla.length > 20));
    assert.ok(grande.razones.includes('prima negociada ≈ $1,200,000 (dinero grande)'));
    assert.ok(grande.razones.includes('vence en 3 días (apuesta de corto plazo)'));
    // el contrato chico solo cumple la regla base
    assert.deepEqual(r.inusuales.find((c) => c.occ === 'CHICO').razones, ['volumen 1.2× el open interest']);
});

test('actividad: une snapshots y open interest por símbolo OCC', async (t) => {
    t.mock.method(alpaca, 'obtenerCadena', async () => ({
        snapshots: {
            WMT261218C00130000: { dailyBar: { v: 670 }, latestQuote: { bp: 4.03, ap: 4.38 } },
            WMT261218P00130000: { dailyBar: { v: 228 }, latestQuote: { bp: 5.93, ap: 6.14 } },
        },
    }));
    t.mock.method(datos, 'obtenerContratos', async () => [
        { symbol: 'WMT261218C00130000', open_interest: '200' },
        { symbol: 'WMT261218P00130000', open_interest: '5000' },
    ]);
    const r = await obtenerActividad({ ticker: 'WMT' }, new Date('2026-11-14T15:00:00Z'));
    assert.equal(r.contratos, 2);
    assert.equal(r.total_inusuales, 1);
    assert.equal(r.inusuales[0].occ, 'WMT261218C00130000');
    assert.equal(r.inusuales[0].ratio, 3.35);
    assert.ok(Array.isArray(r.inusuales[0].razones) && r.inusuales[0].razones[0] === 'volumen 3.4× el open interest');
    await assert.rejects(obtenerActividad({ ticker: 'WMT', dias: 0 }), esBoom(400));
    await assert.rejects(obtenerActividad({ ticker: 'WMT', dias: 'x' }), esBoom(400));
});

// ---------- financiero (SEC) ----------
const factsWmt = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sec-companyfacts-wmt.json'), 'utf8'));

test('SEC: serie anual solo con 10-K de año completo y la reexpresión más reciente gana', () => {
    const facts = { facts: { 'us-gaap': { Revenues: { units: { USD: [
        { end: '2025-01-31', start: '2024-02-01', val: 100, form: '10-K', filed: '2025-03-01' },
        { end: '2025-01-31', start: '2024-02-01', val: 110, form: '10-K', filed: '2026-03-01' }, // reexpresado
        { end: '2024-10-31', start: '2024-08-01', val: 30, form: '10-Q', filed: '2024-12-01' }, // trimestral: fuera
        { end: '2024-01-31', start: '2023-11-01', val: 25, form: '10-K', filed: '2024-03-01' }, // trimestre dentro de 10-K: fuera
    ] } } } } };
    assert.deepEqual(serieAnual(facts, ['Revenues'], true), { '2025-01-31': 110 });
});

test('SEC real (Walmart): extrae 3 años fiscales con los conceptos principales', () => {
    const a = extraerAnuales(factsWmt);
    assert.equal(a.anios.length, 3);
    const [t, p] = a.anios;
    assert.ok(t.fin > p.fin, 'el primer año es el más reciente');
    for (const k of ['ingresos', 'utilidad_neta', 'utilidad_operativa', 'activos', 'flujo_operativo']) {
        assert.ok(t[k] > 0, `${k} debe venir del 10-K`);
    }
    assert.ok(t.ingresos > 600e9, 'Walmart vende más de 600 mil millones al año');
    assert.ok(a.acciones > 7e9, 'acciones en circulación de la portada del 10-K');
});

test('SEC real (Walmart): métricas razonables con un precio dado', () => {
    const m = calcularMetricas(extraerAnuales(factsWmt), 128.12);
    assert.ok(m.cap_mercado > 900e9 && m.cap_mercado < 1.3e12, `cap ${m.cap_mercado}`);
    assert.ok(m.pe > 20 && m.pe < 80, `P/E ${m.pe}`);
    assert.ok(m.margen_operativo > 0.02 && m.margen_operativo < 0.08, `margen ${m.margen_operativo}`);
    assert.ok(m.crec_ingresos > -0.1 && m.crec_ingresos < 0.2, `crecimiento ${m.crec_ingresos}`);
    assert.ok(m.altman_z > 2 && m.altman_z < 10, `Altman ${m.altman_z}`);
    assert.ok(m.piotroski >= 0 && m.piotroski <= 9);
    assert.equal(m.piotroski_evaluados, 9, 'con 2 años completos se evalúan los 9 criterios');
});

test('Piotroski: los 9 criterios con una empresa que mejora en todo = 9', () => {
    const p = { utilidad_neta: 50, activos: 1000, flujo_operativo: 60, deuda_largo_plazo: 300, activos_circulantes: 200, pasivos_circulantes: 200, acciones_diluidas: 100, utilidad_bruta: 300, ingresos: 1000 };
    const t = { utilidad_neta: 80, activos: 1000, flujo_operativo: 120, deuda_largo_plazo: 200, activos_circulantes: 300, pasivos_circulantes: 200, acciones_diluidas: 95, utilidad_bruta: 400, ingresos: 1100 };
    const r = piotroski(t, p);
    assert.equal(r.puntaje, 9);
    assert.equal(r.evaluados, 9);
    // empeora en todo = 0 (pérdida, flujo negativo, más deuda, dilución…)
    const malo = { utilidad_neta: -10, activos: 1000, flujo_operativo: -20, deuda_largo_plazo: 500, activos_circulantes: 100, pasivos_circulantes: 200, acciones_diluidas: 120, utilidad_bruta: 200, ingresos: 900 };
    assert.equal(piotroski(malo, p).puntaje, 0);
    // sin año anterior solo se evalúan 3 criterios
    assert.equal(piotroski(t, null).evaluados, 3);
});

test('Altman Z: fórmula original y null si falta un dato', () => {
    const y = { activos: 1000, pasivos: 600, activos_circulantes: 400, pasivos_circulantes: 200, utilidades_retenidas: 300, utilidad_operativa: 100, ingresos: 1500 };
    // 1.2·0.2 + 1.4·0.3 + 3.3·0.1 + 0.6·(800/600) + 1.0·1.5 = 0.24 + 0.42 + 0.33 + 0.8 + 1.5 = 3.29
    assert.ok(Math.abs(altmanZ(y, 800) - 3.29) < 1e-9);
    assert.equal(altmanZ({ ...y, activos_circulantes: null }, 800), null); // bancos: sin activo circulante
    assert.equal(altmanZ(y, null), null);
});

test('financiero: 400 sin ticker y 503 claro sin SEC_USER_AGENT', async () => {
    const antes = process.env.SEC_USER_AGENT;
    await assert.rejects(obtenerFinanciero({}), esBoom(400));
    delete process.env.SEC_USER_AGENT;
    await assert.rejects(obtenerFinanciero({ ticker: 'WMT' }), (e) => esBoom(503)(e) && /SEC_USER_AGENT/.test(e.message));
    if (antes !== undefined) process.env.SEC_USER_AGENT = antes;
});

// ---------- volatilidad / IV Rank ----------
test('IV en el dinero: 2 strikes más cercanos, ignora IV vacías o absurdas, spread promedio', () => {
    const r = ivEnElDinero([
        { tipo: 'CALL', strike: 125, iv: 0.3316, bid: 6.78, ask: 7.15 },
        { tipo: 'PUT', strike: 125, iv: 0.3394, bid: 3.58, ask: 3.81 },
        { tipo: 'CALL', strike: 130, iv: 0.3168, bid: 4.03, ask: 4.38 },
        { tipo: 'PUT', strike: 130, iv: 0.3318, bid: 5.93, ask: 6.14 },
        { tipo: 'CALL', strike: 128, iv: null, bid: 0, ask: 0 }, // sin IV
        { tipo: 'CALL', strike: 127.5, iv: 5, bid: 1, ask: 2 }, // absurda
        { tipo: 'CALL', strike: 150, iv: 0.4, bid: 0.1, ask: 0.2 }, // lejos
    ], 128.12);
    assert.deepEqual(r.strikes, [130, 125]);
    assert.equal(r.contratos, 4);
    assert.ok(Math.abs(r.iv - 0.3299) < 1e-4); // el mismo 33.0% que se vio en vivo con WMT
    assert.ok(r.spread > 0.03 && r.spread < 0.06);
    assert.equal(ivEnElDinero([], 100), null);
});

test('IV Rank: null con menos de 20 días; rank y percentil con historia', () => {
    assert.deepEqual(calcularIvRank(Array(MIN_DIAS_RANK - 1).fill(0.3), 0.3), { iv_rank: null, iv_percentil: null });
    const historia = Array.from({ length: 21 }, (_, i) => 0.2 + i * 0.01); // 0.20 … 0.40
    const r = calcularIvRank(historia, 0.3);
    assert.equal(r.iv_rank, 50);
    assert.equal(r.iv_percentil, 47.6); // 10 de 21 días tuvieron IV menor
    assert.equal(calcularIvRank(historia, 0.5).iv_rank, 100); // nuevo máximo
});

test('vencimientos mensuales ordenados por cercanía a 30 días (mínimo 14)', () => {
    const v = mensualesCercanos30(new Date('2026-11-14T15:00:00Z'));
    assert.equal(v[0], '2026-12-18');
    assert.ok(!v.includes('2026-11-20'), 'el de 6 días queda fuera');
});

test('volatilidad: usa la cadena real (simulada) y, sin Mongo, no registra pero responde', async (t) => {
    t.mock.method(alpaca, 'obtenerSpot', async () => ({ WMT: 128.12 }));
    t.mock.method(alpaca, 'obtenerCadena', async () => ({ snapshots: {
        WMT261218C00125000: { impliedVolatility: 0.3316, latestQuote: { bp: 6.78, ap: 7.15 } },
        WMT261218P00125000: { impliedVolatility: 0.3394, latestQuote: { bp: 3.58, ap: 3.81 } },
        WMT261218C00130000: { impliedVolatility: 0.3168, latestQuote: { bp: 4.03, ap: 4.38 } },
        WMT261218P00130000: { impliedVolatility: 0.3318, latestQuote: { bp: 5.93, ap: 6.14 } },
    } }));
    const r = await obtenerVolatilidad({ ticker: 'WMT' }, new Date('2026-11-14T15:00:00Z'));
    assert.equal(r.iv, 0.3299);
    assert.equal(r.vencimiento, '2026-12-18');
    assert.equal(r.registrado, false);
    assert.equal(r.iv_rank, null);
    await assert.rejects(obtenerVolatilidad({ ticker: '' }), esBoom(400));
});

test('registrar IV: valida la lista de tickers (400) y pide base de datos (503)', async () => {
    await assert.rejects(registrarVarios({}), esBoom(400));
    await assert.rejects(registrarVarios({ tickers: Array(51).fill('WMT') }), esBoom(400));
    await assert.rejects(registrarVarios({ tickers: ['WMT', '9X'] }), esBoom(400));
    await assert.rejects(registrarVarios({ tickers: ['WMT'] }), esBoom(503));
});
