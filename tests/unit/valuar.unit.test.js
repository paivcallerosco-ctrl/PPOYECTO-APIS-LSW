
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    pdfNormal,
    d1d2,
    precioBS,
    griegas,
    precioBinomial
} from '../../src/api/v1/quant/valuar.js';

// --------------------------------------------------
// DATOS DE PRUEBA
// --------------------------------------------------

const mercado = {
    S: 105,
    K: 100,
    T: 0.5,
    r: 0.05,
    sigma: 0.25,
    q: 0
};

const casiIgual = (actual, esperado, tolerancia = 0.01) => {
    assert.ok(
        Math.abs(actual - esperado) <= tolerancia,
        `Se esperaba ${esperado}, pero se obtuvo ${actual}`
    );
};

// --------------------------------------------------
// PDF NORMAL
// --------------------------------------------------

test('pdfNormal - debe devolver el valor correcto para cero', () => {
    casiIgual(pdfNormal(0), 1 / Math.sqrt(2 * Math.PI), 1e-10);
});

test('pdfNormal - debe ser simétrica para valores positivos y negativos', () => {
    casiIgual(pdfNormal(1), pdfNormal(-1), 1e-10);
});

test('pdfNormal - debe devolver un valor positivo', () => {
    assert.ok(pdfNormal(2) > 0);
});

test('pdfNormal - debe disminuir al alejarse de cero', () => {
    assert.ok(pdfNormal(0) > pdfNormal(1));
    assert.ok(pdfNormal(1) > pdfNormal(2));
});

// --------------------------------------------------
// D1 Y D2
// --------------------------------------------------

test('d1d2 - debe calcular d1 y d2 correctamente', () => {
    const resultado = d1d2(
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    assert.ok(Number.isFinite(resultado.d1));
    assert.ok(Number.isFinite(resultado.d2));

    casiIgual(
        resultado.d2,
        resultado.d1 - mercado.sigma * Math.sqrt(mercado.T),
        1e-10
    );
});

test('d1d2 - debe devolver d1 mayor que d2 con volatilidad positiva', () => {
    const resultado = d1d2(
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    assert.ok(resultado.d1 > resultado.d2);
});

test('d1d2 - debe considerar los dividendos', () => {
    const sinDividendos = d1d2(
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        0
    );

    const conDividendos = d1d2(
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        0.03
    );

    assert.ok(conDividendos.d1 < sinDividendos.d1);
});

// --------------------------------------------------
// PRECIO BLACK-SCHOLES
// --------------------------------------------------

test('precioBS - debe calcular el precio de una CALL', () => {
    const resultado = precioBS(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    assert.ok(Number.isFinite(resultado));
    assert.ok(resultado > 0);
});

test('precioBS - debe calcular el precio de una PUT', () => {
    const resultado = precioBS(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    assert.ok(Number.isFinite(resultado));
    assert.ok(resultado > 0);
});

test('precioBS - debe respetar la paridad PUT-CALL', () => {
    const call = precioBS(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    const put = precioBS(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    const paridad =
        mercado.S * Math.exp(-mercado.q * mercado.T) -
        mercado.K * Math.exp(-mercado.r * mercado.T);

    casiIgual(call - put, paridad, 1e-5);
});

test('precioBS - debe considerar los dividendos', () => {
    const sinDividendos = precioBS(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma
    );

    const conDividendos = precioBS(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        0.05
    );

    assert.ok(conDividendos < sinDividendos);
});

// --------------------------------------------------
// GRIEGAS
// --------------------------------------------------

test('griegas - debe calcular las cinco griegas de una CALL', () => {
    const resultado = griegas(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    for (const nombre of ['delta', 'gamma', 'theta', 'vega', 'rho']) {
        assert.ok(Number.isFinite(resultado[nombre]));
    }
});

test('griegas - debe calcular las cinco griegas de una PUT', () => {
    const resultado = griegas(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    for (const nombre of ['delta', 'gamma', 'theta', 'vega', 'rho']) {
        assert.ok(Number.isFinite(resultado[nombre]));
    }
});

test('griegas - la delta de CALL debe estar entre cero y uno', () => {
    const resultado = griegas(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma
    );

    assert.ok(resultado.delta > 0);
    assert.ok(resultado.delta < 1);
});

test('griegas - la delta de PUT debe estar entre menos uno y cero', () => {
    const resultado = griegas(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma
    );

    assert.ok(resultado.delta > -1);
    assert.ok(resultado.delta < 0);
});

test('griegas - gamma y vega deben ser positivas', () => {
    for (const tipo of ['CALL', 'PUT']) {
        const resultado = griegas(
            tipo,
            mercado.S,
            mercado.K,
            mercado.T,
            mercado.r,
            mercado.sigma
        );

        assert.ok(resultado.gamma > 0);
        assert.ok(resultado.vega > 0);
    }
});

test('griegas - rho debe ser positivo para CALL y negativo para PUT', () => {
    const call = griegas(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma
    );

    const put = griegas(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma
    );

    assert.ok(call.rho > 0);
    assert.ok(put.rho < 0);
});

// --------------------------------------------------
// PRECIO BINOMIAL
// --------------------------------------------------

test('precioBinomial - debe calcular el precio de una CALL europea', () => {
    const resultado = precioBinomial(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        false
    );

    assert.ok(Number.isFinite(resultado));
    assert.ok(resultado > 0);
});

test('precioBinomial - debe calcular el precio de una PUT europea', () => {
    const resultado = precioBinomial(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        false
    );

    assert.ok(Number.isFinite(resultado));
    assert.ok(resultado > 0);
});

test('precioBinomial - CALL europea debe aproximarse a Black-Scholes', () => {
    const binomial = precioBinomial(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        false
    );

    const blackScholes = precioBS(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    casiIgual(binomial, blackScholes, 0.10);
});

test('precioBinomial - PUT europea debe aproximarse a Black-Scholes', () => {
    const binomial = precioBinomial(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        false
    );

    const blackScholes = precioBS(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q
    );

    casiIgual(binomial, blackScholes, 0.10);
});

test('precioBinomial - PUT americana no debe valer menos que la europea', () => {
    const europea = precioBinomial(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        false
    );

    const americana = precioBinomial(
        'PUT',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        mercado.q,
        200,
        true
    );

    assert.ok(americana >= europea);
});

test('precioBinomial - CALL americana sin dividendos debe aproximarse a la europea', () => {
    const europea = precioBinomial(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        0,
        200,
        false
    );

    const americana = precioBinomial(
        'CALL',
        mercado.S,
        mercado.K,
        mercado.T,
        mercado.r,
        mercado.sigma,
        0,
        200,
        true
    );

    casiIgual(americana, europea, 0.001);
});

test('precioBinomial - debe rechazar probabilidades fuera del intervalo permitido', () => {
    assert.throws(
        () => precioBinomial(
            'CALL',
            100,
            100,
            1,
            0.20,
            0.001,
            0,
            200,
            false
        ),
        RangeError
    );
});
