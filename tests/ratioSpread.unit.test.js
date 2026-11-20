
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    esObjeto,
    aplicarPrimas,
    analizar
} from '../../src/api/v2/services/ratioSpread.service.js';

// Comprueba que el error sea HTTP 400 de Boom
const esError400 = (error) => {
    return error.isBoom && error.output.statusCode === 400;
};

// --------------------------------------------------
// ESOBJETO
// --------------------------------------------------

test('esObjeto - debe devolver true para un objeto', () => {
    assert.equal(esObjeto({ ticker: 'AAPL' }), true);
});

test('esObjeto - debe devolver false para null', () => {
    assert.equal(esObjeto(null), false);
});

test('esObjeto - debe devolver false para un arreglo', () => {
    assert.equal(esObjeto([1, 2, 3]), false);
});

test('esObjeto - debe devolver false para valores primitivos', () => {
    assert.equal(esObjeto('AAPL'), false);
    assert.equal(esObjeto(100), false);
    assert.equal(esObjeto(undefined), false);
});

// --------------------------------------------------
// APLICAR PRIMAS
// --------------------------------------------------

test('aplicarPrimas - debe conservar las primas cuando recibe null', () => {
    const piernas = [
        { prima: 2 },
        { prima: 3 }
    ];

    aplicarPrimas(piernas, null);

    assert.equal(piernas[0].prima, 2);
    assert.equal(piernas[1].prima, 3);
});

test('aplicarPrimas - debe asignar las primas k1 y k2', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    aplicarPrimas(piernas, {
        k1: 2.5,
        k2: 1.25
    });

    assert.equal(piernas[0].prima, 2.5);
    assert.equal(piernas[1].prima, 1.25);
});

test('aplicarPrimas - debe aceptar una sola prima', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    aplicarPrimas(piernas, { k1: 2 });

    assert.equal(piernas[0].prima, 2);
    assert.equal(piernas[1].prima, null);
});

test('aplicarPrimas - debe convertir primas numéricas de texto', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    aplicarPrimas(piernas, {
        k1: '2.5',
        k2: '1.5'
    });

    assert.equal(piernas[0].prima, 2.5);
    assert.equal(piernas[1].prima, 1.5);
});

test('aplicarPrimas - debe rechazar primas cuando no recibe un objeto', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    assert.throws(
        () => aplicarPrimas(piernas, 'invalido'),
        esError400
    );
});

test('aplicarPrimas - debe rechazar primas negativas', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    assert.throws(
        () => aplicarPrimas(piernas, { k1: -2 }),
        esError400
    );
});

test('aplicarPrimas - debe rechazar valores no numéricos', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    assert.throws(
        () => aplicarPrimas(piernas, { k1: 'abc' }),
        esError400
    );
});

// --------------------------------------------------
// ANALIZAR - VALIDACIONES INICIALES
// --------------------------------------------------

test('analizar - debe rechazar un cuerpo que no sea objeto', () => {
    assert.throws(
        () => analizar(null),
        esError400
    );
});

test('analizar - debe rechazar cuando mercado no es un objeto', () => {
    assert.throws(
        () => analizar({
            ticker: 'AAPL',
            mercado: null
        }),
        esError400
    );
});

test('analizar - debe rechazar un ticker inválido', () => {
    assert.throws(
        () => analizar({
            ticker: 'AAPL!!!',
            mercado: {}
        }),
        esError400
    );
});


 // --------------------------------------------------
 // ANALIZAR - CÁLCULOS DE RATIO / BACKSPREAD
 // --------------------------------------------------

const crearDatosAnalisis = (variante, tipo) => ({
    ticker: 'aapl',
    variante,
    tipo,
    k1: tipo === 'CALL' ? 100 : 110,
    k2: tipo === 'CALL' ? 110 : 100,
    ratio: {
        corto: 1,
        largo: 2
    },
    mercado: {
        precio_subyacente: 105,
        T: 0.5,
        tasa_libre_riesgo: 0.05,
        volatilidad: 0.25,
        dividendos: 0
    }
});

test('analizar - debe calcular correctamente un Ratio Call', () => {
    const resultado = analizar(
        crearDatosAnalisis('RATIO', 'CALL')
    );

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.variante, 'RATIO');
    assert.equal(resultado.tipo_opcion, 'CALL');

    assert.equal(resultado.piernas.length, 2);
    assert.equal(resultado.piernas[0].accion, 'COMPRA');
    assert.equal(resultado.piernas[1].accion, 'VENTA');

    assert.equal(resultado.ratio.corto, 1);
    assert.equal(resultado.ratio.largo, 2);
});

test('analizar - debe calcular correctamente un Ratio Put', () => {
    const resultado = analizar(
        crearDatosAnalisis('RATIO', 'PUT')
    );

    assert.equal(resultado.variante, 'RATIO');
    assert.equal(resultado.tipo_opcion, 'PUT');

    assert.equal(resultado.piernas[0].accion, 'COMPRA');
    assert.equal(resultado.piernas[1].accion, 'VENTA');

    assert.equal(resultado.piernas[0].strike, 110);
    assert.equal(resultado.piernas[1].strike, 100);
});

test('analizar - debe calcular correctamente un Backspread Call', () => {
    const resultado = analizar(
        crearDatosAnalisis('BACKSPREAD', 'CALL')
    );

    assert.equal(resultado.variante, 'BACKSPREAD');
    assert.equal(resultado.tipo_opcion, 'CALL');

    assert.equal(resultado.piernas[0].accion, 'VENTA');
    assert.equal(resultado.piernas[1].accion, 'COMPRA');
});

test('analizar - debe calcular correctamente un Backspread Put', () => {
    const resultado = analizar(
        crearDatosAnalisis('BACKSPREAD', 'PUT')
    );

    assert.equal(resultado.variante, 'BACKSPREAD');
    assert.equal(resultado.tipo_opcion, 'PUT');

    assert.equal(resultado.piernas[0].accion, 'VENTA');
    assert.equal(resultado.piernas[1].accion, 'COMPRA');

    assert.equal(resultado.piernas[0].strike, 110);
    assert.equal(resultado.piernas[1].strike, 100);
});

test('analizar - debe generar el análisis financiero completo', () => {
    const resultado = analizar(
        crearDatosAnalisis('RATIO', 'CALL')
    );

    assert.ok(resultado.analisis);
    assert.ok(Array.isArray(resultado.analisis.breakevens));
    assert.ok(resultado.analisis.griegas_netas);

    assert.ok(Array.isArray(resultado.curva));
    assert.equal(resultado.curva.length, 41);

    assert.ok(Array.isArray(resultado.escenarios.precio));
    assert.equal(resultado.escenarios.precio.length, 5);

    assert.ok(Array.isArray(resultado.escenarios.volatilidad));
    assert.equal(resultado.escenarios.volatilidad.length, 2);
});

test('analizar - debe utilizar las primas proporcionadas por el mercado', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    datos.primas = {
        k1: 5,
        k2: 2
    };

    const resultado = analizar(datos);

    assert.equal(resultado.piernas[0].prima, 5);
    assert.equal(resultado.piernas[1].prima, 2);

    assert.equal(resultado.piernas[0].prima_origen, 'MERCADO');
    assert.equal(resultado.piernas[1].prima_origen, 'MERCADO');
});

test('analizar - debe rechazar una variante inválida', () => {
    const datos = crearDatosAnalisis('INVALIDA', 'CALL');

    assert.throws(
        () => analizar(datos),
        esError400
    );
});

test('analizar - debe rechazar strikes incorrectos para CALL', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    datos.k1 = 110;
    datos.k2 = 100;

    assert.throws(
        () => analizar(datos),
        esError400
    );
});

test('analizar - debe rechazar un ratio con cantidades iguales', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    datos.ratio = {
        corto: 2,
        largo: 2
    };

    assert.throws(
        () => analizar(datos),
        esError400
    );
});

test('aplicarPrimas - debe conservar las primas cuando recibe undefined', () => {
    const piernas = [
        { prima: 2 },
        { prima: 3 }
    ];

    aplicarPrimas(piernas, undefined);

    assert.equal(piernas[0].prima, 2);
    assert.equal(piernas[1].prima, 3);
});

test('aplicarPrimas - debe ignorar primas individuales null o undefined', () => {
    const piernas = [
        { prima: 5 },
        { prima: 3 }
    ];

    aplicarPrimas(piernas, {
        k1: null,
        k2: undefined
    });

    assert.equal(piernas[0].prima, 5);
    assert.equal(piernas[1].prima, 3);
});

test('aplicarPrimas - debe rechazar una prima como cadena vacía', () => {
    const piernas = [
        { prima: null },
        { prima: null }
    ];

    assert.throws(
        () => aplicarPrimas(piernas, { k1: '' }),
        esError400
    );
});




test('analizar - debe aceptar un ticker omitido y utilizar el ratio predeterminado', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    delete datos.ticker;
    delete datos.ratio;

    const resultado = analizar(datos);

    assert.equal(resultado.ratio.corto, 1);
    assert.equal(resultado.ratio.largo, 2);
});

test('analizar - debe aceptar ticker null y dividendos null', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    datos.ticker = null;
    datos.mercado.dividendos = null;

    const resultado = analizar(datos);

    assert.equal(resultado.ticker, undefined);
    assert.equal(resultado.mercado.dividendos, 0);
});


test('analizar - debe rechazar cuando se omite la volatilidad', () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');

    delete datos.mercado.volatilidad;

    assert.throws(
        () => analizar(datos),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /falta la volatilidad/);
            return true;
        }
    );
});