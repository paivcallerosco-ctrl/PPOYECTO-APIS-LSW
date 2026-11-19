
import test from 'node:test';
import assert from 'node:assert/strict';
import boom from '@hapi/boom';

import {
    redondear,
    conMotor,
    formatearPiernas,
    formatearAnalisis,
    entradaDesdeQuery,
    entradaDesdeBody,
    calcularMetricas,
    calcularMatrizPayoff
} from '../../src/api/v1/services/multipierna.service.js';

// --------------------------------------------------
// DATOS DE PRUEBA
// --------------------------------------------------

const crearPiernas = () => [
    {
        accion: 'COMPRA',
        tipo: 'CALL',
        strike: 100,
        cantidad: 1,
        prima: 5,
        T: 0.5,
        griegas: {
            delta: 0.65,
            gamma: 0.02,
            theta: -0.03,
            vega: 0.15,
            rho: 0.04
        }
    },
    {
        accion: 'VENTA',
        tipo: 'CALL',
        strike: 110,
        cantidad: 2,
        prima: 2,
        T: 0.5,
        griegas: {
            delta: 0.35,
            gamma: 0.01,
            theta: -0.02,
            vega: 0.10,
            rho: 0.03
        }
    }
];

const crearMercado = () => ({
    precio_subyacente: 105,
    tasa_libre_riesgo: 0.05,
    volatilidad: 0.25,
    dividendos: 0,
    T: 0.5
});

const esError400 = error =>
    error.isBoom && error.output.statusCode === 400;

// --------------------------------------------------
// REDONDEAR
// --------------------------------------------------

test('redondear - debe redondear un número a cuatro decimales', () => {
    assert.equal(redondear(1.234567), 1.2346);
});

test('redondear - debe aceptar una cantidad personalizada de decimales', () => {
    assert.equal(redondear(1.234567, 2), 1.23);
});

test('redondear - debe conservar null', () => {
    assert.equal(redondear(null), null);
});

test('redondear - debe conservar valores no numéricos', () => {
    assert.equal(redondear('texto'), 'texto');
    assert.equal(redondear(undefined), undefined);
});

test('redondear - debe conservar valores infinitos', () => {
    assert.equal(redondear(Infinity), Infinity);
});

// --------------------------------------------------
// CONMOTOR
// --------------------------------------------------

test('conMotor - debe devolver el resultado de la función', () => {
    const resultado = conMotor(() => 100);

    assert.equal(resultado, 100);
});

test('conMotor - debe convertir RangeError en error HTTP 400', () => {
    assert.throws(
        () => conMotor(() => {
            throw new RangeError('Parámetro inválido');
        }),
        esError400
    );
});

test('conMotor - debe propagar errores diferentes a RangeError', () => {
    const errorEsperado = new Error('Error interno');

    assert.throws(
        () => conMotor(() => {
            throw errorEsperado;
        }),
        error => error === errorEsperado
    );
});

// --------------------------------------------------
// FORMATEAR PIERNAS
// --------------------------------------------------

test('formatearPiernas - debe formatear correctamente las piernas', () => {
    const resultado = formatearPiernas([
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1,
            T: 0.5678912,
            volatilidad: 0.2567891,
            prima: 5.123456,
            prima_origen: 'MERCADO',
            prima_modelo: 4.987654,
            griegas: {
                delta: 0.654321987,
                gamma: 0.012345678
            }
        }
    ]);

    assert.equal(resultado.length, 1);
    assert.equal(resultado[0].T, 0.567891);
    assert.equal(resultado[0].volatilidad, 0.256789);
    assert.equal(resultado[0].prima, 5.1235);
    assert.equal(resultado[0].prima_modelo, 4.9877);
    assert.equal(resultado[0].griegas.delta, 0.654322);
});

test('formatearPiernas - debe conservar los campos principales', () => {
    const resultado = formatearPiernas(crearPiernas());

    assert.equal(resultado[0].accion, 'COMPRA');
    assert.equal(resultado[0].tipo, 'CALL');
    assert.equal(resultado[0].strike, 100);
    assert.equal(resultado[0].cantidad, 1);
});

// --------------------------------------------------
// FORMATEAR ANÁLISIS
// --------------------------------------------------

test('formatearAnalisis - debe formatear los resultados financieros', () => {
    const analisis = {
        credito_neto: 1.234567,
        breakevens: [98.123456, 112.987654],
        max_ganancia: 10.123456,
        precio_max_ganancia: 105,
        max_perdida: 5.123456,
        precio_max_perdida: 100,
        ganancia_ilimitada: false,
        perdida_ilimitada: false,
        pendiente_final: 0,
        griegas_netas: {
            delta: 0.123456789,
            gamma: 0.012345678,
            theta: -0.123456789
        },
        por_contrato: {
            credito_neto: 1.234567,
            max_ganancia: 10.123456,
            max_perdida: 5.123456,
            griegas_netas: {
                delta: 0.123456789
            }
        }
    };

    const resultado = formatearAnalisis(analisis);

    assert.equal(resultado.credito_neto, 1.2346);
    assert.equal(resultado.breakevens[0], 98.1235);
    assert.equal(resultado.max_ganancia, 10.1235);
    assert.equal(resultado.max_perdida, 5.1235);
    assert.equal(resultado.por_contrato.credito_neto, 1.23);
    assert.equal(resultado.por_contrato.griegas_netas.delta, 0.1235);
});

test('formatearAnalisis - debe conservar ganancias y pérdidas ilimitadas', () => {
    const analisis = {
        credito_neto: 2,
        breakevens: [],
        max_ganancia: null,
        precio_max_ganancia: null,
        max_perdida: null,
        precio_max_perdida: null,
        ganancia_ilimitada: true,
        perdida_ilimitada: true,
        pendiente_final: 1,
        griegas_netas: {},
        por_contrato: {
            credito_neto: 2,
            max_ganancia: null,
            max_perdida: null,
            griegas_netas: {}
        }
    };

    const resultado = formatearAnalisis(analisis);

    assert.equal(resultado.ganancia_ilimitada, true);
    assert.equal(resultado.perdida_ilimitada, true);
    assert.equal(resultado.max_ganancia, null);
    assert.equal(resultado.max_perdida, null);
});

// --------------------------------------------------
// ENTRADA DESDE QUERY
// --------------------------------------------------

test('entradaDesdeQuery - debe interpretar piernas separadas por comas', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'VENTA:CALL:100:1,COMPRA:CALL:110:2',
        precio_subyacente: '105',
        volatilidad: '0.25'
    });

    assert.equal(resultado.piernas.length, 2);
    assert.equal(resultado.piernas[0].accion, 'VENTA');
    assert.equal(resultado.piernas[1].accion, 'COMPRA');
    assert.equal(resultado.mercado.precio_subyacente, '105');
    assert.equal(resultado.mercado.volatilidad, '0.25');
});

test('entradaDesdeQuery - debe interpretar piernas repetidas', () => {
    const resultado = entradaDesdeQuery({
        piernas: [
            'VENTA:CALL:100:1',
            'COMPRA:CALL:110:2'
        ]
    });

    assert.equal(resultado.piernas.length, 2);
});

test('entradaDesdeQuery - debe interpretar piernas en formato JSON', () => {
    const piernas = [
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1
        }
    ];

    const resultado = entradaDesdeQuery({
        piernas: JSON.stringify(piernas)
    });

    assert.equal(resultado.piernas.length, 1);
    assert.equal(resultado.piernas[0].strike, 100);
});

test('entradaDesdeQuery - debe rechazar la ausencia de piernas', () => {
    assert.throws(
        () => entradaDesdeQuery({}),
        esError400
    );
});

test('entradaDesdeQuery - debe rechazar JSON inválido', () => {
    assert.throws(
        () => entradaDesdeQuery({
            piernas: '[{"accion":'
        }),
        esError400
    );
});

test('entradaDesdeQuery - debe rechazar campos de mercado repetidos', () => {
    assert.throws(
        () => entradaDesdeQuery({
            piernas: 'VENTA:CALL:100:1',
            precio_subyacente: ['100', '105']
        }),
        esError400
    );
});

test('entradaDesdeQuery - debe rechazar parámetros numéricos repetidos', () => {
    assert.throws(
        () => entradaDesdeQuery({
            piernas: 'VENTA:CALL:100:1',
            puntos: ['10', '20']
        }),
        esError400
    );
});

test('entradaDesdeQuery - debe interpretar las opciones de la matriz', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'VENTA:CALL:100:1',
        eje: 'VOLATILIDAD',
        desde: '90',
        hasta: '120',
        puntos: '20',
        columnas: '5',
        cambios: '-0.1,0,0.1'
    });

    assert.equal(resultado.opciones.eje, 'VOLATILIDAD');
    assert.equal(resultado.opciones.desde, 90);
    assert.equal(resultado.opciones.hasta, 120);
    assert.equal(resultado.opciones.puntos, 20);
    assert.equal(resultado.opciones.columnas, 5);
    assert.deepEqual(resultado.opciones.cambios, [-0.1, 0, 0.1]);
});

// --------------------------------------------------
// ENTRADA DESDE BODY
// --------------------------------------------------

test('entradaDesdeBody - debe aceptar un cuerpo válido', () => {
    const body = {
        piernas: crearPiernas(),
        mercado: crearMercado(),
        eje: 'DIAS',
        puntos: 20
    };

    const resultado = entradaDesdeBody(body);

    assert.equal(resultado.piernas.length, 2);
    assert.deepEqual(resultado.mercado, body.mercado);
    assert.equal(resultado.opciones.eje, 'DIAS');
    assert.equal(resultado.opciones.puntos, 20);
});

test('entradaDesdeBody - debe rechazar un cuerpo nulo', () => {
    assert.throws(
        () => entradaDesdeBody(null),
        esError400
    );
});

test('entradaDesdeBody - debe rechazar un cuerpo que sea arreglo', () => {
    assert.throws(
        () => entradaDesdeBody([]),
        esError400
    );
});

test('entradaDesdeBody - debe rechazar piernas que no sean arreglo', () => {
    assert.throws(
        () => entradaDesdeBody({
            piernas: {},
            mercado: {}
        }),
        esError400
    );
});

test('entradaDesdeBody - debe rechazar mercado nulo', () => {
    assert.throws(
        () => entradaDesdeBody({
            piernas: [],
            mercado: null
        }),
        esError400
    );
});

test('entradaDesdeBody - debe rechazar mercado en formato arreglo', () => {
    assert.throws(
        () => entradaDesdeBody({
            piernas: [],
            mercado: []
        }),
        esError400
    );
});

// --------------------------------------------------
// CALCULAR MÉTRICAS
// --------------------------------------------------

test('calcularMetricas - debe generar las métricas de la estrategia', () => {
    const resultado = calcularMetricas({
        piernas: crearPiernas(),
        mercado: crearMercado()
    });

    assert.ok(Number.isFinite(resultado.credito_neto));
    assert.ok(Array.isArray(resultado.breakevens));
    assert.ok(resultado.griegas_netas);
    assert.ok(Number.isFinite(resultado.delta_neta));
    assert.ok(resultado.vencimiento_referencia);
    assert.ok(Array.isArray(resultado.piernas));
    assert.ok(Array.isArray(resultado.avisos));
});

test('calcularMetricas - debe convertir errores RangeError en HTTP 400', () => {
    const mercado = crearMercado();
    mercado.precio_subyacente = 0;

    assert.throws(
        () => calcularMetricas({
            piernas: crearPiernas(),
            mercado
        }),
        esError400
    );
});

// --------------------------------------------------
// CALCULAR MATRIZ PAYOFF
// --------------------------------------------------

test('calcularMatrizPayoff - debe generar una matriz de pérdidas y ganancias', () => {
    const resultado = calcularMatrizPayoff({
        piernas: crearPiernas(),
        mercado: crearMercado(),
        opciones: {}
    });

    assert.ok(resultado.eje);
    assert.equal(
        resultado.unidad,
        'P/L por acción (multiplica por 100 para un contrato)'
    );

    assert.ok(Array.isArray(resultado.precios));
    assert.ok(Array.isArray(resultado.columnas));
    assert.ok(Array.isArray(resultado.valores));

    assert.equal(resultado.valores.length, resultado.precios.length);
});

test('calcularMatrizPayoff - debe generar matriz por volatilidad', () => {
    const resultado = calcularMatrizPayoff({
        piernas: crearPiernas(),
        mercado: crearMercado(),
        opciones: {
            eje: 'VOLATILIDAD'
        }
    });

    assert.equal(resultado.eje, 'VOLATILIDAD');
    assert.ok(resultado.columnas.length > 0);
});

test('calcularMatrizPayoff - debe convertir errores del motor en HTTP 400', () => {
    const mercado = crearMercado();
    mercado.precio_subyacente = 0;

    assert.throws(
        () => calcularMatrizPayoff({
            piernas: crearPiernas(),
            mercado,
            opciones: {}
        }),
        esError400
    );
});


test('entradaDesdeQuery - debe interpretar una prima opcional', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'VENTA:CALL:100:1:5'
    });

    assert.equal(resultado.piernas[0].prima, '5');
});

test('entradaDesdeQuery - debe interpretar el vencimiento como tiempo numérico', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'VENTA:CALL:100:1:5:0.5'
    });

    assert.equal(resultado.piernas[0].prima, '5');
    assert.equal(resultado.piernas[0].T, '0.5');
});

test('entradaDesdeQuery - debe interpretar el vencimiento como fecha', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'VENTA:CALL:100:1:5:2027-01-15'
    });

    assert.equal(
        resultado.piernas[0].fecha_vencimiento,
        '2027-01-15'
    );
});

test('entradaDesdeQuery - debe aceptar una prima omitida y un vencimiento por fecha', () => {
    const resultado = entradaDesdeQuery({
        piernas: 'COMPRA:CALL:100:1::2027-01-15'
    });

    assert.equal(resultado.piernas[0].prima, undefined);
    assert.equal(
        resultado.piernas[0].fecha_vencimiento,
        '2027-01-15'
    );
});