// FIC: Pruebas unitarias del servicio de The Wheel (v2) con mocks de Mongoose y del broker (no usan base de datos).
// Venían de una versión anterior del Wheel; se quitaron las que probaban reglas que ya no existen (crear directo en
// ABIERTA, listar sin paginar, ejecutar sin candado). Ese comportamiento actual lo cubren tests/wheel.unit.test.js,
// tests/wheelOperaciones.unit.test.js y tests/integracion/wheel.integration.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import * as brokers from '../../src/api/v2/services/brokers/index.js';

import {
    analizar,
    crear,
    avanzar,
    resumenCiclo,
    listar,
    ejecutar,
    estadoEnVivo
} from '../../src/api/v2/services/wheel.service.js';

import Posicion from '../../src/api/v2/models/Posicion.js';


function crearSesionMock() {

    return {
        startTransaction: () => {},
        commitTransaction: async () => {},
        abortTransaction: async () => {},
        endSession: () => {}
    };

}

const fechaFutura = () => {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + 90);
    return fecha.toISOString();
};

const datosValidos = {
    ticker: 'AAPL',
    tipo_operacion: 'CASH_SECURED_PUT',
    strike: 100,
    fecha_vencimiento: fechaFutura(),
    prima_cobrada: 2,
    contratos: 2,
    precio_subyacente: 105,
    volatilidad: 0.30
};

// 1. Cash-Secured Put válida
test('Wheel: analiza correctamente una Cash-Secured Put', () => {

    const resultado = analizar(datosValidos);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.tipo_operacion, 'CASH_SECURED_PUT');

    assert.equal(resultado.analisis.capital_asegurado, 20000);
    assert.equal(resultado.analisis.ingreso_prima_total, 400);
    assert.equal(resultado.analisis.punto_equilibrio, 98);

});

// 2. Covered Call válida
test('Wheel: analiza correctamente una Covered Call', () => {

    const resultado = analizar({
        ...datosValidos,
        tipo_operacion: 'COVERED_CALL'
    });

    assert.equal(resultado.tipo_operacion, 'COVERED_CALL');
    assert.equal(resultado.analisis.capital_asegurado, 21000);
    assert.equal(resultado.analisis.ingreso_prima_total, 400);
    assert.equal(resultado.analisis.punto_equilibrio, 103);

});

// 3. Tipo de operación inválido
test('Wheel: rechaza un tipo de operación inválido', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            tipo_operacion: 'INVALIDA'
        }),
        error => error.output?.statusCode === 400
    );

});

// 4. Fecha vencida
test('Wheel: rechaza una fecha de vencimiento pasada', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            fecha_vencimiento: '2020-01-01'
        }),
        error => error.output?.statusCode === 400
    );

});

// 5. Precio subyacente inválido
test('Wheel: rechaza precio subyacente igual a cero', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            precio_subyacente: 0
        }),
        error => error.output?.statusCode === 400
    );

});

// 6. Strike inválido
test('Wheel: rechaza un strike igual a cero', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            strike: 0
        }),
        error => error.output?.statusCode === 400
    );

});

// 7. Prima negativa
test('Wheel: rechaza una prima negativa', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            prima_cobrada: -2
        }),
        error => error.output?.statusCode === 400
    );

});

// 8. Contratos igual a cero
test('Wheel: rechaza cero contratos', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            contratos: 0
        }),
        error => error.output?.statusCode === 400
    );

});

// 9. Contratos decimales
test('Wheel: rechaza contratos decimales', () => {

    assert.throws(
        () => analizar({
            ...datosValidos,
            contratos: 1.5
        }),
        error => error.output?.statusCode === 400
    );

});

function simularConsultaPosiciones(t, posiciones) {

    t.mock.method(Posicion, 'find', () => ({
        sort: () => Promise.resolve(posiciones)
    }));

}

test('Wheel: rechaza un ciclo sin posiciones', async (t) => {

    simularConsultaPosiciones(t, []);

    await assert.rejects(
        () => resumenCiclo('ciclo-inexistente'),
        error => error.output?.statusCode === 404
    );

});

test('Wheel: calcula correctamente un ciclo iniciado', async (t) => {

    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            prima_cobrada: 2,
            contratos: 1
        }
    ];

    simularConsultaPosiciones(t, posiciones);

    const resultado = await resumenCiclo('ciclo-001');

    assert.equal(resultado.estado_general, 'INICIADO');
    assert.equal(resultado.primas_totales_cobradas, 200);
    assert.equal(resultado.pl_realizado_estimado, 0);

});

test('Wheel: identifica un ciclo con acciones abiertas', async (t) => {

    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ASIGNADA',
            prima_cobrada: 2,
            contratos: 1
        },
        {
            tipo_operacion: 'ACCIONES',
            estado: 'ABIERTA',
            precio_entrada: 98,
            contratos: 1
        }
    ];

    simularConsultaPosiciones(t, posiciones);

    const resultado = await resumenCiclo('ciclo-002');

    assert.equal(resultado.estado_general, 'EN_PROCESO');
    assert.equal(resultado.primas_totales_cobradas, 200);
    assert.equal(resultado.historial.length, 2);

});


test('Wheel: calcula las ganancias de un ciclo completado', async (t) => {

    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'EXPIRADA',
            prima_cobrada: 2,
            contratos: 1
        },
        {
            tipo_operacion: 'COVERED_CALL',
            estado: 'CERRADA',
            strike: 110,
            prima_cobrada: 1.5,
            contratos: 2
        },
        {
            tipo_operacion: 'ACCIONES',
            estado: 'CERRADA',
            precio_entrada: 100,
            contratos: 2
        }
    ];

    simularConsultaPosiciones(t, posiciones);

    const resultado = await resumenCiclo('ciclo-003');

    assert.equal(resultado.estado_general, 'COMPLETADO');

    assert.equal(resultado.primas_totales_cobradas, 500);

    assert.equal(resultado.pl_realizado_estimado, 2500);

});

test('Wheel: genera automáticamente un ciclo cuando no se proporciona', async (t) => {

    t.mock.method(Posicion.prototype, 'save', async function () {
        return this;
    });

    const resultado = await crear({
        ticker: 'MSFT',
        tipo_operacion: 'CASH_SECURED_PUT',
        strike: 400,
        prima_cobrada: 5,
        contratos: 1,
        fecha_vencimiento: new Date('2027-12-17')
    });

    assert.ok(resultado.ciclo_id);

    assert.match(
        resultado.ciclo_id,
        /^[a-f\d]{24}$/i
    );

});


//rechazar posición inexistente: 
test('Wheel: rechaza avanzar una posición inexistente', async (t) => {

    const session = crearSesionMock();

    let abortada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => null
    }));

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'EXPIRAR' }
        ),
        error => {
            assert.equal(error.output.statusCode, 404);
            return true;
        }
    );

    assert.equal(abortada, true);

});

//rechazar el ejercicio cuando no hay opciones abiertas: 
test('Wheel: rechaza ejercer una Covered Call sin acciones abiertas', async (t) => {

    const session = crearSesionMock();
    let abortada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    const call = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 110,
        ciclo_id: 'ciclo-006'
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => call
    }));

    t.mock.method(Posicion, 'findOne', () => ({
        session: async () => null
    }));

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'EJERCER' }
        ),
        error => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /No se encontraron acciones abiertas/);
            return true;
        }
    );

    assert.equal(abortada, true);

});

//error al crear las acciones:
test('Wheel: aborta la transacción si falla la creación de acciones', async (t) => {

    const session = crearSesionMock();

    let abortada = false;
    let confirmada = false;
    let finalizada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    session.commitTransaction = async () => {
        confirmada = true;
    };

    session.endSession = () => {
        finalizada = true;
    };

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        contratos: 2,
        costo_base_ajustado: 98,
        ciclo_id: 'ciclo-008',
        primas_totales: 400,

        save: async () => doc
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    t.mock.method(Posicion.prototype, 'save', async () => {
        throw new Error('Error al crear acciones');
    });

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'ASIGNAR' }
        ),
        error => {
            assert.equal(error.output.statusCode, 500);
            return true;
        }
    );

    assert.equal(abortada, true);
    assert.equal(confirmada, false);
    assert.equal(finalizada, true);

});

//error al cerrar las acciones:
test('Wheel: aborta la transacción si falla el cierre de acciones', async (t) => {

    const session = crearSesionMock();

    let abortada = false;
    let confirmada = false;
    let finalizada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    session.commitTransaction = async () => {
        confirmada = true;
    };

    session.endSession = () => {
        finalizada = true;
    };

    const call = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 110,
        ciclo_id: 'ciclo-009',

        save: async () => call
    };

    const acciones = {
        ticker: 'AAPL',
        tipo_operacion: 'ACCIONES',
        estado: 'ABIERTA',
        precio_entrada: 100,
        ciclo_id: 'ciclo-009',

        save: async () => {
            throw new Error('Error al cerrar acciones');
        }
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => call
    }));

    t.mock.method(Posicion, 'findOne', () => ({
        session: async () => acciones
    }));

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'EJERCER' }
        ),
        error => {
            assert.equal(error.output.statusCode, 500);
            return true;
        }
    );

    assert.equal(abortada, true);
    assert.equal(confirmada, false);
    assert.equal(finalizada, true);

});


//contratos no proporcionados: 
test('Wheel: utiliza un contrato cuando no se especifica la cantidad', () => {

    const datos = { ...datosValidos };
    delete datos.contratos;

    const resultado = analizar(datos);

    assert.equal(resultado.analisis.capital_asegurado, 10000);
    assert.equal(resultado.analisis.ingreso_prima_total, 200);

});

//contratos con valor null
test('Wheel: utiliza un contrato cuando contratos es null', () => {

    const resultado = analizar({
        ...datosValidos,
        contratos: null
    });

    assert.equal(resultado.analisis.capital_asegurado, 10000);
    assert.equal(resultado.analisis.ingreso_prima_total, 200);

});

//Identificador inválido: 
test('Wheel: rechaza ejecutar una posición con ID inválido', async () => {

    await assert.rejects(
        () => ejecutar('id-invalido'),
        error => error.output?.statusCode === 400
    );

});

//Posición inexistente.
test('Wheel: rechaza ejecutar una posición inexistente', async (t) => {

    t.mock.method(Posicion, 'findById', async () => null);

    await assert.rejects(
        () => ejecutar('507f1f77bcf86cd799439011'),
        error => error.output?.statusCode === 404
    );

});


//Posición Cerrada
test('Wheel: rechaza ejecutar una posición cerrada', async (t) => {

    const doc = {
        estado: 'CERRADA',
        tipo_operacion: 'CASH_SECURED_PUT'
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        () => ejecutar('507f1f77bcf86cd799439011'),
        error => {
            assert.equal(error.output.statusCode, 409);
            assert.match(error.message, /Solo se puede ejecutar/);
            return true;
        }
    );

});

//Rechazar operación de acciones.
test('Wheel: rechaza enviar una orden de ACCIONES a Alpaca', async (t) => {

    const doc = {
        estado: 'ABIERTA',
        tipo_operacion: 'ACCIONES'
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        () => ejecutar('507f1f77bcf86cd799439011'),
        error => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /ACCIONES a Alpaca/);
            return true;
        }
    );

});

//Ciclo sin posiciones abiertas.
test('Wheel: rechaza consultar un ciclo sin posiciones abiertas', async (t) => {

    t.mock.method(Posicion, 'find', async () => []);

    await assert.rejects(
        () => estadoEnVivo('ciclo-001'),
        error => {

            assert.equal(error.output.statusCode, 404);

            assert.match(
                error.message,
                /No hay posiciones abiertas en este ciclo/
            );

            return true;
        }
    );

});


//volatilidad predeterminada
test('Wheel: analizar utiliza volatilidad predeterminada cuando no se proporciona', () => {
    const resultado = analizar({
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        strike: 100,
        fecha_vencimiento: '2027-12-31',
        prima_cobrada: 5,
        contratos: 1,
        precio_subyacente: 110
    });

    assert.ok(resultado);
    assert.equal(resultado.tipo_operacion, 'CASH_SECURED_PUT');
    assert.equal(resultado.ticker, 'AAPL');
});

//contratos predeterminados.
test('Wheel: crear utiliza un contrato cuando no se especifica la cantidad', async (t) => {
    let posicionGuardada;

    t.mock.method(Posicion.prototype, 'save', async function () {
        posicionGuardada = this;
        return this;
    });

    const resultado = await crear({
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        strike: 100,
        fecha_vencimiento: new Date('2027-12-31'),
        prima_cobrada: 5
    });

    assert.ok(resultado);
    assert.equal(posicionGuardada.contratos, 1);
    assert.equal(posicionGuardada.primas_totales, 500);
    assert.equal(posicionGuardada.costo_base_ajustado, 95);
});

//Transformar errores de guardado en BadRequest
/*test('Wheel: crear transforma errores de guardado en BadRequest', async (t) => {
    t.mock.method(Posicion.prototype, 'save', async () => {
        throw new Error('Error de guardado simulado');
    });

    await assert.rejects(
        crear({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: new Date('2027-12-31'),
            prima_cobrada: 5,
            contratos: 1
        }),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /Error de guardado simulado/);
            return true;
        }
    );
});*/

//una posición sin prima cobrada
test('Wheel: resumenCiclo considera cero cuando la prima no está definida', async (t) => {
    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            prima_cobrada: undefined,
            contratos: 1
        }
    ];

    t.mock.method(Posicion, 'find', () => ({
        sort: async () => posiciones
    }));

    const resultado = await resumenCiclo('ciclo-001');

    assert.equal(resultado.primas_totales_cobradas, 0);
});

//ciclo sin posiciones
test('Wheel: resumenCiclo rechaza un ciclo sin posiciones', async (t) => {
    t.mock.method(Posicion, 'find', () => ({
        sort: async () => []
    }));

    await assert.rejects(
        resumenCiclo('ciclo-inexistente'),
        (error) => {
            assert.equal(error.output.statusCode, 404);
            assert.match(error.message, /No se encontró el ciclo/);
            return true;
        }
    );
});


test('Wheel: resumenCiclo devuelve INICIADO cuando no hay acciones abiertas ni posiciones cerradas', async (t) => {

    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            prima_cobrada: 5,
            contratos: 2
        }
    ];

    const consulta = {
        sort: async () => posiciones
    };

    t.mock.method(Posicion, 'find', () => consulta);

    const resultado = await resumenCiclo('ciclo-001');

    assert.equal(resultado.estado_general, 'INICIADO');
    assert.equal(resultado.primas_totales_cobradas, 1000);
    assert.equal(resultado.historial.length, 1);
});

//ciclo completado:
test('Wheel: resumenCiclo devuelve COMPLETADO cuando hay posiciones cerradas', async (t) => {

    const posiciones = [
        {
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'EXPIRADA',
            prima_cobrada: 5,
            contratos: 2
        }
    ];

    const consulta = {
        sort: async () => posiciones
    };

    t.mock.method(Posicion, 'find', () => consulta);

    const resultado = await resumenCiclo('ciclo-001');

    assert.equal(resultado.estado_general, 'COMPLETADO');
    assert.equal(resultado.primas_totales_cobradas, 1000);
    assert.equal(resultado.historial.length, 1);

});