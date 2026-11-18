
import test from 'node:test';
import assert from 'node:assert/strict';

import { analizar } from '../../src/api/v2/services/backspread.service.js';

const mercadoValido = {
    precio_subyacente: 105,
    T: 0.5,
    tasa_libre_riesgo: 0.05,
    volatilidad: 0.25,
    dividendos: 0,
};

const callValido = {
    ticker: 'AAPL',
    tipo: 'CALL',
    k1: 100,
    k2: 110,
    primas: {
        k1: 8,
        k2: 3,
    },
    mercado: mercadoValido,
};

const putValido = {
    ticker: 'AAPL',
    tipo: 'PUT',
    k1: 110,
    k2: 100,
    primas: {
        k1: 8,
        k2: 3,
    },
    mercado: mercadoValido,
};

test('Backspread CALL: acepta una configuración válida', () => {
    const resultado = analizar(callValido);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.estrategia, 'BACKSPREAD');
    assert.equal(resultado.tipo_opcion, 'CALL');

    assert.deepEqual(resultado.ratio, {
        corto: 1,
        largo: 2,
    });
});

test('Backspread PUT: acepta una configuración válida', () => {
    const resultado = analizar(putValido);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.estrategia, 'BACKSPREAD');
    assert.equal(resultado.tipo_opcion, 'PUT');

    assert.deepEqual(resultado.ratio, {
        corto: 1,
        largo: 2,
    });
});

test('Backspread: el ratio siempre es 1:2', () => {
    const entrada = {
        ...callValido,
        ratio: {
            corto: 10,
            largo: 20,
        },
    };

    const resultado = analizar(entrada);

    assert.deepEqual(resultado.ratio, {
        corto: 1,
        largo: 2,
    });
});

test('Backspread: normaliza el ticker a mayúsculas', () => {
    const entrada = {
        ...callValido,
        ticker: 'aapl',
    };

    const resultado = analizar(entrada);

    assert.equal(resultado.ticker, 'AAPL');
});

test('Backspread: rechaza un tipo de opción inválido', () => {
    const entrada = {
        ...callValido,
        tipo: 'INVALIDO',
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza un ticker inválido', () => {
    const entrada = {
        ...callValido,
        ticker: 'AAPL!!!',
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza primas negativas', () => {
    const entrada = {
        ...callValido,
        primas: {
            k1: -1,
            k2: 3,
        },
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza primas que no sean numéricas', () => {
    const entrada = {
        ...callValido,
        primas: {
            k1: 'abc',
            k2: 3,
        },
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza primas con estructura inválida', () => {
    const entrada = {
        ...callValido,
        primas: [],
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza un cuerpo que no sea un objeto', () => {
    assert.throws(() => analizar(null));
    assert.throws(() => analizar([]));
});

test('Backspread: rechaza un mercado que no sea un objeto', () => {
    const entrada = {
        ...callValido,
        mercado: null,
    };

    assert.throws(() => analizar(entrada));
});

test('Backspread: rechaza una entrada sin tipo', () => {
    const entrada = {
        ...callValido,
    };

    delete entrada.tipo;

    assert.throws(() => analizar(entrada));
});



test('Backspread CALL: devuelve una estructura de análisis completa', () => {
    const resultado = analizar(callValido);

    assert.ok(resultado.mercado);
    assert.ok(resultado.piernas);
    assert.ok(resultado.analisis);
    assert.ok(resultado.curva);
    assert.ok(resultado.escenarios);
    assert.ok(Array.isArray(resultado.curva));
    assert.ok(resultado.curva.length > 0);
});

test('Backspread PUT: devuelve una estructura de análisis completa', () => {
    const resultado = analizar(putValido);

    assert.ok(resultado.mercado);
    assert.ok(resultado.piernas);
    assert.ok(resultado.analisis);
    assert.ok(resultado.curva);
    assert.ok(resultado.escenarios);
    assert.ok(Array.isArray(resultado.curva));
    assert.ok(resultado.curva.length > 0);
});

test('Backspread CALL: la curva contiene valores numéricos', () => {
    const resultado = analizar(callValido);

    for (const punto of resultado.curva) {
        assert.ok(Number.isFinite(punto.precio));
        assert.ok(Number.isFinite(punto.pl_vencimiento));
        assert.ok(Number.isFinite(punto.pl_hoy));
    }
});

test('Backspread PUT: la curva contiene valores numéricos', () => {
    const resultado = analizar(putValido);

    for (const punto of resultado.curva) {
        assert.ok(Number.isFinite(punto.precio));
        assert.ok(Number.isFinite(punto.pl_vencimiento));
        assert.ok(Number.isFinite(punto.pl_hoy));
    }
});

test('Backspread CALL: los escenarios contienen análisis de precio y volatilidad', () => {
    const resultado = analizar(callValido);

    assert.ok(Array.isArray(resultado.escenarios.precio));
    assert.ok(Array.isArray(resultado.escenarios.volatilidad));
    assert.ok(resultado.escenarios.precio.length > 0);
    assert.ok(resultado.escenarios.volatilidad.length > 0);
});

test('Backspread PUT: los escenarios contienen análisis de precio y volatilidad', () => {
    const resultado = analizar(putValido);

    assert.ok(Array.isArray(resultado.escenarios.precio));
    assert.ok(Array.isArray(resultado.escenarios.volatilidad));
    assert.ok(resultado.escenarios.precio.length > 0);
    assert.ok(resultado.escenarios.volatilidad.length > 0);
});



test('Backspread: inspección de estructura financiera', () => {
    const resultado = analizar(callValido);

    console.log('\n--- BACKSPREAD CALL ---');
    console.dir(resultado, { depth: null });

    const resultadoPut = analizar(putValido);

    console.log('\n--- BACKSPREAD PUT ---');
    console.dir(resultadoPut, { depth: null });
});


test('Backspread CALL: valida crédito, breakevens y pérdida máxima', () => {
    const resultado = analizar(callValido);

    assert.equal(resultado.analisis.credito_neto, 2);

    assert.deepEqual(
        resultado.analisis.breakevens,
        [102, 118]
    );

    assert.equal(resultado.analisis.max_perdida, -8);
    assert.equal(resultado.analisis.precio_max_perdida, 110);

    assert.equal(resultado.analisis.ganancia_ilimitada, true);
    assert.equal(resultado.analisis.perdida_ilimitada, false);

    assert.equal(resultado.analisis.por_contrato.credito_neto, 200);
    assert.equal(resultado.analisis.por_contrato.max_perdida, -800);
});

test('Backspread PUT: valida crédito, breakevens y ganancias máximas', () => {
    const resultado = analizar(putValido);

    assert.equal(resultado.analisis.credito_neto, 2);

    assert.deepEqual(
        resultado.analisis.breakevens,
        [92, 108]
    );

    assert.equal(resultado.analisis.max_ganancia, 92);
    assert.equal(resultado.analisis.precio_max_ganancia, 0);

    assert.equal(resultado.analisis.max_perdida, -8);
    assert.equal(resultado.analisis.precio_max_perdida, 100);

    assert.equal(resultado.analisis.ganancia_ilimitada, false);
    assert.equal(resultado.analisis.perdida_ilimitada, false);

    assert.equal(resultado.analisis.por_contrato.max_ganancia, 9200);
    assert.equal(resultado.analisis.por_contrato.max_perdida, -800);
});