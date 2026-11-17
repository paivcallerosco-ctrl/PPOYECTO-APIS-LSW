// Regresiones V4: pico teórico, break-even, débito y filtro alcista del recomendador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analizar } from '../src/api/v1/services/pmcc.service.js';
import { recomendarPMCC } from '../src/api/v1/services/pmccRecomendar.service.js';
import { precioBS } from '../src/api/v1/quant/valuar.js';

const base = {
    ticker: 'AAA', precio_subyacente: 100, k_leaps: 60, k_short: 190,
    T_leaps: 2, T_short: 0.1, prima_leaps: 43, prima_short: 0.5,
    volatilidad: 0.30, tasa_libre_riesgo: 0.05,
};

test('PMCC: máximo modelado en el strike corto aunque esté fuera del rango 0.5x..1.5x del spot', () => {
    const r = analizar(base);
    const debito = base.prima_leaps - base.prima_short;
    const esperado = (precioBS('CALL', base.k_short, base.k_leaps, 1.9, 0.05, 0.30, 0) - debito) * 100;
    assert.equal(r.analisis.precio_max_ganancia, 190);
    assert.ok(Math.abs(r.analisis.por_contrato.ganancia_pico_teorica - esperado) < 0.02);
    assert.equal(r.analisis.por_contrato.max_ganancia, r.analisis.por_contrato.ganancia_pico_teorica);
    assert.match(r.analisis.advertencia_resultado, /NO ganancias garantizadas/);
    assert.match(r.avisos.join(' '), /estimaciones teóricas/);
});

test('PMCC: equilibrio modelado por bisección y pérdida en S=0', () => {
    const r = analizar(base);
    const be = r.analisis.breakevens;
    assert.ok(be > 0 && be < base.k_short);
    const residual = precioBS('CALL', be, base.k_leaps, 1.9, 0.05, 0.30, 0) - (base.prima_leaps - base.prima_short);
    assert.ok(Math.abs(residual) < 0.01, `P/L del equilibrio: ${residual}`);
});

test('PMCC: estructura de crédito no puede presentarse como un débito positivo', () => {
    assert.throws(() => analizar({ ...base, prima_leaps: 2, prima_short: 3 }), (e) =>
        e.output.statusCode === 422 && /débito neto debe ser positivo/.test(e.message));
});

test('PMCC: dividendos positivos mantienen el máximo modelado en el strike corto', () => {
    const r = analizar({ ...base, dividendos: 0.02 });
    assert.equal(r.analisis.precio_max_ganancia, 190);
    assert.ok(Number.isFinite(r.analisis.por_contrato.ganancia_pico_teorica));
});

test('PMCC: acción sin tendencia alcista es descartada antes de consultar opciones', async () => {
    const barras = Array.from({ length: 70 }, (_, i) => ({
        c: 190 - i, h: 191 - i, l: 189 - i, o: 190 - i, v: 1_000_000,
    }));
    const r = await recomendarPMCC({
        universo: ['AAA'], spots: { AAA: 100 }, barras: { AAA: barras }, poder_compra: 20_000,
    });
    assert.deepEqual(r.empresas, []);
    assert.equal(r.descartadas[0].ticker, 'AAA');
    assert.match(r.descartadas[0].motivo, /PMCC requiere tendencia alcista/);
});
