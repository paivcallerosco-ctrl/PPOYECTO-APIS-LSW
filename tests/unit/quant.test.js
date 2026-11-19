import test from 'node:test';
import assert from 'node:assert/strict';
import { precioBS, griegas, precioBinomial } from '../../src/api/v1/quant/valuar.js';
import { ivNewtonRaphson, limitesPrecio } from '../../src/api/v1/quant/iv.js';
import { construirPiernasRatio } from '../../src/api/v1/quant/multipierna.js';

// Datos de referencia: S=100, K=100, T=0.25 años, r=5%, sigma=30%
const S = 100, K = 100, T = 0.25, r = 0.05, sigma = 0.30;
const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, msg ?? `${a} vs ${b}`);

// ---------- Black-Scholes ----------
test('BS: paridad put-call (C - P = S - K*e^(-rT))', () => {
    const c = precioBS('CALL', S, K, T, r, sigma);
    const p = precioBS('PUT', S, K, T, r, sigma);
    cerca(c - p, S - K * Math.exp(-r * T), 1e-9);
});

test('BS: el precio de una opción nunca es negativo', () => {
    assert.ok(precioBS('CALL', 50, 100, T, r, sigma) >= 0);
    assert.ok(precioBS('PUT', 200, 100, T, r, sigma) >= 0);
});

test('BS: un call sube cuando sube la volatilidad', () => {
    assert.ok(precioBS('CALL', S, K, T, r, 0.40) > precioBS('CALL', S, K, T, r, 0.20));
});

test('BS: con dividendos (q) el call vale menos', () => {
    assert.ok(precioBS('CALL', S, K, T, r, sigma, 0.03) < precioBS('CALL', S, K, T, r, sigma, 0));
});

// ---------- Griegas ----------
test('Griegas: delta call - delta put = 1 (sin dividendos)', () => {
    const gc = griegas('CALL', S, K, T, r, sigma);
    const gp = griegas('PUT', S, K, T, r, sigma);
    cerca(gc.delta - gp.delta, 1, 1e-9);
});

test('Griegas: delta call en (0,1) y delta put en (-1,0)', () => {
    const gc = griegas('CALL', S, K, T, r, sigma);
    const gp = griegas('PUT', S, K, T, r, sigma);
    assert.ok(gc.delta > 0 && gc.delta < 1);
    assert.ok(gp.delta < 0 && gp.delta > -1);
});

test('Griegas: gamma y vega son iguales en call y put y positivas', () => {
    const gc = griegas('CALL', S, K, T, r, sigma);
    const gp = griegas('PUT', S, K, T, r, sigma);
    cerca(gc.gamma, gp.gamma, 1e-12);
    cerca(gc.vega, gp.vega, 1e-12);
    assert.ok(gc.gamma > 0 && gc.vega > 0);
});

test('Griegas: theta del call largo es negativa (por día)', () => {
    assert.ok(griegas('CALL', S, K, T, r, sigma).theta < 0);
});

test('Griegas: vega por 1% coincide con la diferencia de precios', () => {
    const g = griegas('CALL', S, K, T, r, sigma);
    const dif = precioBS('CALL', S, K, T, r, sigma + 0.01) - precioBS('CALL', S, K, T, r, sigma);
    cerca(g.vega, dif, 0.01);
});

// ---------- Binomial ----------
test('Binomial CRR converge al precio de Black-Scholes (europeo)', () => {
    const bs = precioBS('CALL', S, K, T, r, sigma);
    const bin = precioBinomial('CALL', S, K, T, r, sigma, 0, 500, false);
    cerca(bin, bs, 0.05);
});

// ---------- Volatilidad implícita ----------
test('IV Newton-Raphson recupera la sigma original', () => {
    const precio = precioBS('CALL', S, K, T, r, sigma);
    const res = ivNewtonRaphson('CALL', precio, S, K, T, r);
    assert.equal(res.convergio, true);
    cerca(res.iv, sigma, 1e-6);
});

test('IV funciona también con puts', () => {
    const precio = precioBS('PUT', S, 110, T, r, 0.25);
    const res = ivNewtonRaphson('PUT', precio, S, 110, T, r);
    assert.equal(res.convergio, true);
    cerca(res.iv, 0.25, 1e-6);
});

test('limitesPrecio: el precio teórico cae dentro de los límites sin arbitraje', () => {
    const { minimo, maximo } = limitesPrecio('CALL', S, K, T, r);
    const c = precioBS('CALL', S, K, T, r, sigma);
    assert.ok(c >= minimo && c <= maximo);
});

// ---------- Ratio Spread / Backspread ----------
test('Ratio call 1:2 compra 1 en K1 y vende 2 en K2', () => {
    const [p1, p2] = construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110 });
    assert.deepEqual([p1.accion, p1.strike, p1.cantidad], ['COMPRA', 100, 1]);
    assert.deepEqual([p2.accion, p2.strike, p2.cantidad], ['VENTA', 110, 2]);
});

test('Backspread invierte las acciones del ratio', () => {
    const [p1, p2] = construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110 });
    assert.equal(p1.accion, 'VENTA');
    assert.equal(p2.accion, 'COMPRA');
});

test('Ratio put exige k1 > k2', () => {
    assert.throws(
        () => construirPiernasRatio({ variante: 'RATIO', tipo: 'PUT', k1: 90, k2: 100 }),
        /k1 > k2/
    );
});

test('Ratio call exige k1 < k2', () => {
    assert.throws(
        () => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 110, k2: 100 }),
        /k1 < k2/
    );
});

test('Ratio rechaza cantidades iguales o no enteras', () => {
    assert.throws(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 2, largo: 2 } }), RangeError);
    assert.throws(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 1, largo: 1.5 } }), RangeError);
});

test('Ratio rechaza variante o tipo inválidos y strikes iguales', () => {
    assert.throws(() => construirPiernasRatio({ variante: 'OTRA', tipo: 'CALL', k1: 100, k2: 110 }), /variante/);
    assert.throws(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'X', k1: 100, k2: 110 }), /tipo/);
    assert.throws(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 100 }), /iguales/);
});