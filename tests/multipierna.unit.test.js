
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    validarPiernas,
    valuarPiernas,
    pagoVencimiento,
    pagoHoy,
    analizarPosicion,
    curvaPL,
    escenarios,
    matrizPL,
    construirPiernasRatio
} from '../../src/api/v2/quant/multipierna.js';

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
        T: 0.5
    },
    {
        accion: 'VENTA',
        tipo: 'CALL',
        strike: 110,
        cantidad: 2,
        prima: 2,
        T: 0.5
    }
];

const crearMercado = () => ({
    precio_subyacente: 105,
    tasa_libre_riesgo: 0.05,
    volatilidad: 0.25,
    dividendos: 0,
    T: 0.5
});

// --------------------------------------------------
// VALIDAR PIERNAS
// --------------------------------------------------

test('validarPiernas - debe aceptar piernas correctamente estructuradas', () => {
    const resultado = validarPiernas(crearPiernas());

    assert.equal(resultado.length, 2);
    assert.equal(resultado[0].accion, 'COMPRA');
    assert.equal(resultado[0].tipo, 'CALL');
    assert.equal(resultado[0].signo, 1);
    assert.equal(resultado[1].signo, -1);
});

test('validarPiernas - debe normalizar acciones y tipos', () => {
    const piernas = [
        {
            accion: ' compra ',
            tipo: ' call ',
            strike: 100,
            cantidad: 1,
            T: 0.5
        }
    ];

    const resultado = validarPiernas(piernas);

    assert.equal(resultado[0].accion, 'COMPRA');
    assert.equal(resultado[0].tipo, 'CALL');
});

test('validarPiernas - debe rechazar un arreglo vacío', () => {
    assert.throws(() => validarPiernas([]), RangeError);
});

test('validarPiernas - debe rechazar un valor que no sea arreglo', () => {
    assert.throws(() => validarPiernas(null), RangeError);
});

test('validarPiernas - debe rechazar una pierna nula', () => {
    assert.throws(() => validarPiernas([null]), RangeError);
});

test('validarPiernas - debe rechazar una acción inválida', () => {
    const piernas = crearPiernas();
    piernas[0].accion = 'MANTENER';

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar un tipo de opción inválido', () => {
    const piernas = crearPiernas();
    piernas[0].tipo = 'FUTURO';

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar un strike menor o igual a cero', () => {
    const piernas = crearPiernas();
    piernas[0].strike = 0;

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar cantidades no enteras', () => {
    const piernas = crearPiernas();
    piernas[0].cantidad = 1.5;

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar primas negativas', () => {
    const piernas = crearPiernas();
    piernas[0].prima = -2;

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar volatilidades no positivas', () => {
    const piernas = crearPiernas();
    piernas[0].iv = 0;

    assert.throws(() => validarPiernas(piernas), RangeError);
});

test('validarPiernas - debe rechazar tiempos de vencimiento inválidos', () => {
    const piernas = crearPiernas();
    piernas[0].T = -0.5;

    assert.throws(() => validarPiernas(piernas), RangeError);
});

// --------------------------------------------------
// VALUAR PIERNAS
// --------------------------------------------------

test('valuarPiernas - debe calcular las primas y griegas', () => {
    const resultado = valuarPiernas(
        crearPiernas(),
        crearMercado()
    );

    assert.equal(resultado.length, 2);

    assert.ok(Number.isFinite(resultado[0].prima_modelo));
    assert.ok(Number.isFinite(resultado[0].volatilidad));
    assert.ok(resultado[0].griegas);
    assert.ok(Number.isFinite(resultado[0].griegas.delta));
});

test('valuarPiernas - debe conservar las primas proporcionadas', () => {
    const piernas = crearPiernas();

    const resultado = valuarPiernas(
        piernas,
        crearMercado()
    );

    assert.equal(resultado[0].prima, 5);
    assert.equal(resultado[1].prima, 2);
    assert.equal(resultado[0].prima_origen, 'MERCADO');
});

test('valuarPiernas - debe calcular la prima cuando no se proporciona', () => {
    const piernas = crearPiernas();
    piernas[0].prima = null;

    const resultado = valuarPiernas(
        piernas,
        crearMercado()
    );

    assert.equal(resultado[0].prima_origen, 'MODELO');
    assert.equal(resultado[0].prima, resultado[0].prima_modelo);
});

test('valuarPiernas - debe rechazar un precio subyacente inválido', () => {
    const mercado = crearMercado();
    mercado.precio_subyacente = 0;

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

test('valuarPiernas - debe rechazar una tasa de interés no numérica', () => {
    const mercado = crearMercado();
    mercado.tasa_libre_riesgo = 'invalida';

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

test('valuarPiernas - debe rechazar volatilidad faltante', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.volatilidad = null;

    piernas[0].iv = null;
    piernas[1].iv = null;

    assert.throws(
        () => valuarPiernas(piernas, mercado),
        RangeError
    );
});

test('valuarPiernas - debe utilizar la volatilidad individual de cada pierna', () => {
    const piernas = crearPiernas();

    piernas[0].iv = 0.30;

    const resultado = valuarPiernas(
        piernas,
        crearMercado()
    );

    assert.equal(resultado[0].volatilidad, 0.30);
    assert.equal(resultado[1].volatilidad, 0.25);
});

// --------------------------------------------------
// PAGO AL VENCIMIENTO
// --------------------------------------------------

test('pagoVencimiento - debe calcular correctamente una ganancia en CALL', () => {
    const piernas = [
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1,
            prima: 5,
            T: 0.5
        }
    ];

    const resultado = pagoVencimiento(
        piernas,
        crearMercado(),
        110
    );

    assert.equal(resultado, 5);
});

test('pagoVencimiento - debe calcular correctamente una pérdida en CALL', () => {
    const piernas = [
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1,
            prima: 5,
            T: 0.5
        }
    ];

    const resultado = pagoVencimiento(
        piernas,
        crearMercado(),
        100
    );

    assert.equal(resultado, -5);
});

test('pagoVencimiento - debe calcular correctamente una PUT comprada', () => {
    const piernas = [
        {
            accion: 'COMPRA',
            tipo: 'PUT',
            strike: 110,
            cantidad: 1,
            prima: 4,
            T: 0.5
        }
    ];

    const resultado = pagoVencimiento(
        piernas,
        crearMercado(),
        100
    );

    assert.equal(resultado, 6);
});

test('pagoVencimiento - debe rechazar un precio final negativo', () => {
    assert.throws(
        () => pagoVencimiento(
            crearPiernas(),
            crearMercado(),
            -10
        ),
        RangeError
    );
});

// --------------------------------------------------
// PAGO ACTUAL
// --------------------------------------------------

test('pagoHoy - debe calcular un resultado numérico', () => {
    const resultado = pagoHoy(
        crearPiernas(),
        crearMercado(),
        105
    );

    assert.ok(Number.isFinite(resultado));
});

test('pagoHoy - debe rechazar un precio final no numérico', () => {
    assert.throws(
        () => pagoHoy(
            crearPiernas(),
            crearMercado(),
            'invalido'
        ),
        RangeError
    );
});



// --------------------------------------------------
// CURVA DE PÉRDIDAS Y GANANCIAS
// --------------------------------------------------

test('curvaPL - debe generar 41 puntos por defecto', () => {
    const resultado = curvaPL(
        crearPiernas(),
        crearMercado()
    );

    assert.equal(resultado.length, 41);
    assert.ok(Number.isFinite(resultado[0].precio));
    assert.ok(Number.isFinite(resultado[0].pl_hoy));
    assert.ok(Number.isFinite(resultado[0].pl_vencimiento));
});

test('curvaPL - debe aceptar una cantidad personalizada de puntos', () => {
    const resultado = curvaPL(
        crearPiernas(),
        crearMercado(),
        { puntos: 10 }
    );

    assert.equal(resultado.length, 10);
});

test('curvaPL - debe rechazar intervalos inválidos', () => {
    assert.throws(
        () => curvaPL(
            crearPiernas(),
            crearMercado(),
            { desde: 1.5, hasta: 1 }
        ),
        RangeError
    );
});

test('curvaPL - debe rechazar menos de dos puntos', () => {
    assert.throws(
        () => curvaPL(
            crearPiernas(),
            crearMercado(),
            { puntos: 1 }
        ),
        RangeError
    );
});

// --------------------------------------------------
// ESCENARIOS
// --------------------------------------------------

test('escenarios - debe generar escenarios de precio y volatilidad', () => {
    const resultado = escenarios(
        crearPiernas(),
        crearMercado()
    );

    assert.equal(resultado.precio.length, 5);
    assert.equal(resultado.volatilidad.length, 2);
});

test('escenarios - debe incluir cambios positivos y negativos de precio', () => {
    const resultado = escenarios(
        crearPiernas(),
        crearMercado()
    );

    assert.equal(resultado.precio[0].cambio_precio, -0.10);
    assert.equal(resultado.precio[4].cambio_precio, 0.10);
});

// --------------------------------------------------
// MATRIZ DE P/L
// --------------------------------------------------

test('matrizPL - debe generar una matriz por días', () => {
    const resultado = matrizPL(
        crearPiernas(),
        crearMercado()
    );

    assert.equal(resultado.eje, 'DIAS');
    assert.equal(resultado.precios.length, 21);
    assert.equal(resultado.columnas.length, 5);
    assert.equal(resultado.valores.length, 21);
    assert.equal(resultado.valores[0].length, 5);
});

test('matrizPL - debe generar una matriz por volatilidad', () => {
    const resultado = matrizPL(
        crearPiernas(),
        crearMercado(),
        { eje: 'VOLATILIDAD' }
    );

    assert.equal(resultado.eje, 'VOLATILIDAD');
    assert.equal(resultado.columnas.length, 5);
});

test('matrizPL - debe rechazar un eje inválido', () => {
    assert.throws(
        () => matrizPL(
            crearPiernas(),
            crearMercado(),
            { eje: 'INVALIDO' }
        ),
        RangeError
    );
});

test('matrizPL - debe rechazar una cantidad de columnas inválida', () => {
    assert.throws(
        () => matrizPL(
            crearPiernas(),
            crearMercado(),
            { columnas: 1 }
        ),
        RangeError
    );
});

test('matrizPL - debe rechazar cambios de volatilidad no numéricos', () => {
    assert.throws(
        () => matrizPL(
            crearPiernas(),
            crearMercado(),
            {
                eje: 'VOLATILIDAD',
                cambios: ['invalido']
            }
        ),
        RangeError
    );
});

// --------------------------------------------------
// CONSTRUIR PIERNAS RATIO / BACKSPREAD
// --------------------------------------------------

test('construirPiernasRatio - debe construir un Ratio Call', () => {
    const resultado = construirPiernasRatio({
        variante: 'RATIO',
        tipo: 'CALL',
        k1: 100,
        k2: 110
    });

    assert.equal(resultado.length, 2);
    assert.equal(resultado[0].accion, 'COMPRA');
    assert.equal(resultado[1].accion, 'VENTA');
    assert.equal(resultado[0].cantidad, 1);
    assert.equal(resultado[1].cantidad, 2);
});

test('construirPiernasRatio - debe construir un Ratio Put', () => {
    const resultado = construirPiernasRatio({
        variante: 'RATIO',
        tipo: 'PUT',
        k1: 110,
        k2: 100
    });

    assert.equal(resultado[0].accion, 'COMPRA');
    assert.equal(resultado[1].accion, 'VENTA');
});

test('construirPiernasRatio - debe construir un Backspread Call', () => {
    const resultado = construirPiernasRatio({
        variante: 'BACKSPREAD',
        tipo: 'CALL',
        k1: 100,
        k2: 110
    });

    assert.equal(resultado[0].accion, 'VENTA');
    assert.equal(resultado[1].accion, 'COMPRA');
});

test('construirPiernasRatio - debe construir un Backspread Put', () => {
    const resultado = construirPiernasRatio({
        variante: 'BACKSPREAD',
        tipo: 'PUT',
        k1: 110,
        k2: 100
    });

    assert.equal(resultado[0].accion, 'VENTA');
    assert.equal(resultado[1].accion, 'COMPRA');
});

test('construirPiernasRatio - debe rechazar una variante inválida', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'INVALIDA',
            tipo: 'CALL',
            k1: 100,
            k2: 110
        }),
        RangeError
    );
});

test('construirPiernasRatio - debe rechazar strikes iguales', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'RATIO',
            tipo: 'CALL',
            k1: 100,
            k2: 100
        }),
        RangeError
    );
});

test('construirPiernasRatio - debe rechazar el orden incorrecto de strikes', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'RATIO',
            tipo: 'CALL',
            k1: 110,
            k2: 100
        }),
        RangeError
    );
});

test('construirPiernasRatio - debe rechazar cantidades iguales', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'RATIO',
            tipo: 'CALL',
            k1: 100,
            k2: 110,
            ratio: {
                corto: 2,
                largo: 2
            }
        }),
        RangeError
    );
});


 // --------------------------------------------------
 // VALIDACIONES ADICIONALES DEL MERCADO
 // --------------------------------------------------

test('validarMercado - debe rechazar un mercado nulo', () => {
    assert.throws(
        () => valuarPiernas(crearPiernas(), null),
        RangeError
    );
});

test('validarMercado - debe rechazar dividendos no numéricos', () => {
    const mercado = crearMercado();
    mercado.dividendos = 'invalido';

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

test('validarMercado - debe rechazar volatilidad igual a cero', () => {
    const mercado = crearMercado();
    mercado.volatilidad = 0;

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

test('validarMercado - debe rechazar tiempo de vencimiento igual a cero', () => {
    const mercado = crearMercado();
    mercado.T = 0;

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

test('validarMercado - debe rechazar una fecha de referencia inválida', () => {
    const mercado = crearMercado();
    mercado.fecha_referencia = 'fecha-invalida';

    assert.throws(
        () => valuarPiernas(crearPiernas(), mercado),
        RangeError
    );
});

// --------------------------------------------------
// CÁLCULO DE TIEMPO POR FECHAS DE VENCIMIENTO
// --------------------------------------------------

test('tiempoPierna - debe calcular T usando la fecha de vencimiento de la pierna', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.T = null;
    mercado.fecha_referencia = '2026-01-01T00:00:00.000Z';

    piernas[0].T = null;
    piernas[0].fecha_vencimiento = '2027-01-01T00:00:00.000Z';

    const resultado = valuarPiernas(piernas, mercado);

    assert.ok(resultado[0].T > 0);
    assert.ok(resultado[0].T < 1.01);
});

test('tiempoPierna - debe calcular T usando la fecha de vencimiento del mercado', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.T = null;
    mercado.fecha_referencia = '2026-01-01T00:00:00.000Z';
    mercado.fecha_vencimiento = '2027-01-01T00:00:00.000Z';

    piernas[0].T = null;
    piernas[1].T = null;

    const resultado = valuarPiernas(piernas, mercado);

    assert.ok(resultado.every(p => p.T > 0));
    assert.ok(resultado.every(p => p.T < 1.01));
});

test('tiempoPierna - debe rechazar una fecha de vencimiento inválida en una pierna', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    piernas[0].T = null;
    piernas[0].fecha_vencimiento = 'fecha-invalida';

    assert.throws(
        () => valuarPiernas(piernas, mercado),
        RangeError
    );
});

test('tiempoPierna - debe rechazar una fecha de vencimiento inválida en el mercado', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.T = null;
    mercado.fecha_vencimiento = 'fecha-invalida';

    piernas[0].T = null;
    piernas[1].T = null;

    assert.throws(
        () => valuarPiernas(piernas, mercado),
        RangeError
    );
});

test('tiempoPierna - debe rechazar una fecha de vencimiento pasada', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.T = null;
    mercado.fecha_referencia = '2026-01-01T00:00:00.000Z';

    piernas[0].T = null;
    piernas[0].fecha_vencimiento = '2025-01-01T00:00:00.000Z';

    assert.throws(
        () => valuarPiernas(piernas, mercado),
        RangeError
    );
});

test('tiempoPierna - debe rechazar la ausencia de tiempo y fecha de vencimiento', () => {
    const piernas = crearPiernas();
    const mercado = crearMercado();

    mercado.T = null;
    mercado.fecha_vencimiento = null;

    piernas[0].T = null;
    piernas[0].fecha_vencimiento = null;

    assert.throws(
        () => valuarPiernas(piernas, mercado),
        RangeError
    );
});

// --------------------------------------------------
// ANÁLISIS CON VENCIMIENTOS DISTINTOS
// --------------------------------------------------

test('analizarPosicion - debe advertir cuando las piernas tienen vencimientos distintos', () => {
    const piernas = crearPiernas();

    piernas[0].T = 0.25;
    piernas[1].T = 0.5;

    const resultado = analizarPosicion(
        piernas,
        crearMercado()
    );

    assert.equal(
        resultado.vencimiento_referencia.vencimientos_distintos,
        true
    );

    assert.ok(
        resultado.avisos.some(aviso =>
            aviso.includes('vencimientos distintos')
        )
    );
});

// --------------------------------------------------
// BISECCIÓN Y PUNTOS DE EQUILIBRIO
// --------------------------------------------------

test('analizarPosicion - debe encontrar el punto de equilibrio mediante bisección', () => {
    const piernas = [
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1,
            prima: 5,
            T: 0.5
        }
    ];

    const resultado = analizarPosicion(
        piernas,
        crearMercado()
    );

    assert.ok(
        resultado.breakevens.some(
            punto => Math.abs(punto - 105) < 0.01
        )
    );
});

// --------------------------------------------------
// VALIDACIONES ADICIONALES DE MATRIZ
// --------------------------------------------------

test('matrizPL - debe rechazar más de 201 puntos', () => {
    assert.throws(
        () => matrizPL(
            crearPiernas(),
            crearMercado(),
            { puntos: 202 }
        ),
        RangeError
    );
});

// --------------------------------------------------
// VALIDACIONES ADICIONALES DE RATIO
// --------------------------------------------------

test('construirPiernasRatio - debe rechazar cantidades de ratio no enteras', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'RATIO',
            tipo: 'CALL',
            k1: 100,
            k2: 110,
            ratio: {
                corto: 1.5,
                largo: 2
            }
        }),
        RangeError
    );
});

test('construirPiernasRatio - debe rechazar cantidades de ratio menores a uno', () => {
    assert.throws(
        () => construirPiernasRatio({
            variante: 'RATIO',
            tipo: 'CALL',
            k1: 100,
            k2: 110,
            ratio: {
                corto: 0,
                largo: 2
            }
        }),
        RangeError
    );
});

