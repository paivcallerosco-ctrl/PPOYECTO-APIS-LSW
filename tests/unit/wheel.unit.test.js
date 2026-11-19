
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import * as brokers from '../../src/api/v1/services/brokers/index.js';

import {
    analizar,
    crear,
    avanzar,
    resumenCiclo,
    listar,
    ejecutar,
    estadoEnVivo
} from '../../src/api/v1/services/wheel.service.js';

import Posicion from '../../src/api/v1/models/Posicion.js';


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



test('Wheel: filtra posiciones correctamente por ticker y estado', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            estado: 'ABIERTA',
            tipo_operacion: 'CASH_SECURED_PUT'
        }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {

        assert.deepEqual(filtro, {
            ticker: 'AAPL',
            estado: 'ABIERTA',
            tipo_operacion: {
                $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES']
            }
        });

        return {
            sort: (orden) => {
                assert.deepEqual(orden, { createdAt: -1 });
                return Promise.resolve(posiciones);
            }
        };

    });

    const resultado = await listar({
        ticker: 'aapl',
        estado: 'abierta'
    });

    assert.equal(resultado.length, 1);
    assert.equal(resultado[0].ticker, 'AAPL');

});


test('Wheel: lista posiciones sin filtros adicionales', async (t) => {

    const posiciones = [
        { ticker: 'AAPL' },
        { ticker: 'MSFT' }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {

        assert.deepEqual(filtro, {
            tipo_operacion: {
                $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES']
            }
        });

        return {
            sort: () => Promise.resolve(posiciones)
        };

    });

    const resultado = await listar();

    assert.equal(resultado.length, 2);

});

// 6. CREAR

test('Wheel: crea correctamente una Cash-Secured Put', async (t) => {

    t.mock.method(Posicion.prototype, 'save', async function () {
        return this;
    });

    const datos = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        strike: 100,
        fecha_vencimiento: new Date('2027-12-17'),
        prima_cobrada: 2,
        contratos: 1,
        fecha_apertura: new Date(),
        ciclo_id: 'ciclo-001'
    };

    const resultado = await crear(datos);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.tipo_operacion, 'CASH_SECURED_PUT');
    assert.equal(resultado.strike, 100);
    assert.equal(resultado.prima_cobrada, 2);
    assert.equal(resultado.contratos, 1);

    assert.equal(resultado.estado, 'ABIERTA');
    assert.equal(resultado.ciclo_id, 'ciclo-001');

    assert.equal(resultado.costo_base_ajustado, 98);
    assert.equal(resultado.primas_totales, 200);

});

test('Wheel: crea correctamente una Covered Call', async (t) => {

    t.mock.method(Posicion.prototype, 'save', async function () {
        return this;
    });

    const datos = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        strike: 110,
        fecha_vencimiento: new Date('2027-12-17'),
        prima_cobrada: 3,
        contratos: 2,
        fecha_apertura: new Date(),
        ciclo_id: 'ciclo-002'
    };

    const resultado = await crear(datos);

    assert.equal(resultado.tipo_operacion, 'COVERED_CALL');
    assert.equal(resultado.estado, 'ABIERTA');

    assert.equal(resultado.costo_base_ajustado, null);
    assert.equal(resultado.primas_totales, 600);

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

test('Wheel: convierte errores de MongoDB en errores HTTP 400', async (t) => {

    t.mock.method(Posicion.prototype, 'save', async function () {
        throw new Error('Error de persistencia');
    });

    await assert.rejects(
        () => crear({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            prima_cobrada: 2,
            contratos: 1,
            fecha_vencimiento: new Date('2027-12-17')
        }),
        error => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /Error de persistencia/);
            return true;
        }
    );

});

//expirar una posición correctamente: 
test('Wheel: expira correctamente una posición abierta', async (t) => {

    const session = crearSesionMock();

    let confirmacion = false;

    session.commitTransaction = async () => {
        confirmacion = true;
    };

    const doc = {
        estado: 'ABIERTA',
        save: async function () {
            return this;
        }
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    const resultado = await avanzar(
        '507f1f77bcf86cd799439011',
        { accion: 'EXPIRAR' }
    );

    assert.equal(resultado.mensaje, 'Posición expirada. Prima asegurada.');
    assert.equal(resultado.posicion.estado, 'EXPIRADA');
    assert.equal(confirmacion, true);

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

//rechazar una posición cerrada
test('Wheel: rechaza modificar una posición que ya está cerrada', async (t) => {

    const session = crearSesionMock();

    let abortada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    const doc = {
        estado: 'CERRADA'
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'EXPIRAR' }
        ),
        error => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /posición ya está cerrada/i);
            return true;
        }
    );

    assert.equal(abortada, true);

});

test('Wheel: asigna una Cash-Secured Put y crea acciones', async (t) => {

    const session = crearSesionMock();

    let confirmacion = false;
    let accionesGuardadas = [];

    session.commitTransaction = async () => {
        confirmacion = true;
    };

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        contratos: 2,
        costo_base_ajustado: 98,
        ciclo_id: 'ciclo-004',
        primas_totales: 400,
        estado: 'ABIERTA',

        save: async function (options) {
            assert.equal(options.session, session);
            return this;
        }
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    t.mock.method(Posicion.prototype, 'save', async function (options) {

        accionesGuardadas.push({
            posicion: this,
            options
        });

        return this;

    });

    const resultado = await avanzar(
        '507f1f77bcf86cd799439011',
        { accion: 'ASIGNAR' }
    );

    // Verificar posición original
    assert.equal(doc.estado, 'ASIGNADA');

    // Verificar mensaje
    assert.equal(
        resultado.mensaje,
        'Put asignado. Acciones creadas con costo ajustado.'
    );

    // Verificar nueva posición
    assert.equal(resultado.nueva_posicion.ticker, 'AAPL');
    assert.equal(resultado.nueva_posicion.tipo_operacion, 'ACCIONES');
    assert.equal(resultado.nueva_posicion.contratos, 2);
    assert.equal(resultado.nueva_posicion.precio_entrada, 98);
    assert.equal(resultado.nueva_posicion.estado, 'ABIERTA');
    assert.equal(resultado.nueva_posicion.ciclo_id, 'ciclo-004');

    // Verificar guardado y transacción
    assert.equal(accionesGuardadas.length, 1);
    assert.equal(accionesGuardadas[0].options.session, session);
    assert.equal(confirmacion, true);

});

//ejercer covered call
test('Wheel: ejerce una Covered Call y cierra las acciones', async (t) => {

    const session = crearSesionMock();
    let confirmacion = false;

    session.commitTransaction = async () => {
        confirmacion = true;
    };

    const call = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 110,
        ciclo_id: 'ciclo-005',

        save: async function (options) {
            assert.equal(options.session, session);
            return this;
        }
    };

    const acciones = {
        ticker: 'AAPL',
        tipo_operacion: 'ACCIONES',
        estado: 'ABIERTA',
        precio_entrada: 100,
        ciclo_id: 'ciclo-005',

        save: async function (options) {
            assert.equal(options.session, session);
            return this;
        }
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => call
    }));

    t.mock.method(Posicion, 'findOne', (filtro) => {

        assert.deepEqual(filtro, {
            ciclo_id: 'ciclo-005',
            tipo_operacion: 'ACCIONES',
            estado: 'ABIERTA'
        });

        return {
            session: async () => acciones
        };

    });

    const resultado = await avanzar(
        '507f1f77bcf86cd799439011',
        { accion: 'EJERCER' }
    );

    assert.equal(call.estado, 'CERRADA');
    assert.equal(acciones.estado, 'CERRADA');

    assert.ok(call.fecha_cierre instanceof Date);
    assert.ok(acciones.fecha_cierre instanceof Date);

    assert.equal(
        resultado.mensaje,
        'Wheel completado. Acciones llamadas y ciclo cerrado.'
    );

    assert.equal(resultado.posicion, call);
    assert.equal(confirmacion, true);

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

//rechazar un strike inferior: 
test('Wheel: rechaza ejercer cuando el strike es inferior al costo base', async (t) => {

    const session = crearSesionMock();
    let abortada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    const call = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 95,
        ciclo_id: 'ciclo-007'
    };

    const acciones = {
        ticker: 'AAPL',
        tipo_operacion: 'ACCIONES',
        estado: 'ABIERTA',
        precio_entrada: 100,
        ciclo_id: 'ciclo-007'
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
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /strike del Call debe ser mayor o igual al costo base/);
            return true;
        }
    );

    assert.equal(abortada, true);

    // La posición no debe modificarse.
    assert.equal(call.estado, 'ABIERTA');
    assert.equal(acciones.estado, 'ABIERTA');

});

//Rechazar acción inválida:
test('Wheel: rechaza una acción inválida', async (t) => {

    const session = crearSesionMock();

    let abortada = false;
    let finalizada = false;

    session.abortTransaction = async () => {
        abortada = true;
    };

    session.endSession = () => {
        finalizada = true;
    };

    const doc = {
        estado: 'ABIERTA',
        tipo_operacion: 'CASH_SECURED_PUT'
    };

    t.mock.method(mongoose, 'startSession', async () => session);

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    await assert.rejects(
        () => avanzar(
            '507f1f77bcf86cd799439011',
            { accion: 'VENDER' }
        ),
        error => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /Acción inválida/);
            return true;
        }
    );

    assert.equal(abortada, true);
    assert.equal(finalizada, true);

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


//ejecución exitosa de una orden
test('Wheel: ejecuta correctamente una orden en Alpaca', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            return this;
        }
    };

    let ordenEnviada = null;

    const brokerMock = {
        enviarOrden: async (orden) => {

            ordenEnviada = orden;

            return {
                id: 'orden-test-001',
                status: 'accepted'
            };
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    const resultado = await ejecutar(
        '507f1f77bcf86cd799439011',
        brokerMock
    );

    // Verificar orden enviada
    assert.deepEqual(ordenEnviada, {
        symbol: 'AAPL270115P00100000',
        qty: '2',
        side: 'sell',
        type: 'market',
        time_in_force: 'day'
    });

    // Verificar actualización de posición
    assert.equal(doc.estado, 'ENVIADA');

    assert.equal(doc.broker.nombre, 'ALPACA');
    assert.equal(doc.broker.orden_id, 'orden-test-001');
    assert.equal(doc.broker.estado_orden, 'accepted');

    // Verificar respuesta
    assert.equal(
        resultado.message,
        'Orden enviada a Alpaca exitosamente.'
    );

    assert.equal(resultado.estado, 'ENVIADA');

});

//construcción automática del símbolo OCC
test('Wheel: construye automáticamente el símbolo OCC', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,

        save: async function () {
            return this;
        }
    };

    let ordenEnviada = null;

    const brokerMock = {
        enviarOrden: async (orden) => {
            ordenEnviada = orden;

            return {
                id: 'orden-test-002',
                status: 'accepted'
            };
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await ejecutar(
        '507f1f77bcf86cd799439011',
        brokerMock
    );

    assert.equal(
        ordenEnviada.symbol,
        'AAPL270115P00100000'
    );

    assert.equal(doc.estado, 'ENVIADA');

});

//Rechazo de una orden de alpaca
test('Wheel: maneja correctamente el rechazo de una orden por Alpaca', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            throw new Error('No debería guardar una orden rechazada');
        }
    };

    const brokerMock = {
        enviarOrden: async () => {
            throw new Error('insufficient buying power');
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        () => ejecutar(
            '507f1f77bcf86cd799439011',
            brokerMock
        ),
        error => {

            assert.equal(error.output.statusCode, 502);

            assert.match(
                error.message,
                /Alpaca rechazó la orden/
            );

            assert.match(
                error.message,
                /insufficient buying power/
            );

            return true;
        }
    );

    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.broker, undefined);

});

//manejo de mercado cerrado.
test('Wheel: rechaza ejecutar órdenes cuando el mercado está cerrado', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            return this;
        }
    };

    const brokerMock = {
        enviarOrden: async () => {
            throw new Error('market hours are closed');
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        () => ejecutar(
            '507f1f77bcf86cd799439011',
            brokerMock
        ),
        error => {

            assert.equal(error.output.statusCode, 400);

            assert.match(
                error.message,
                /La bolsa de valores está cerrada/
            );

            assert.match(
                error.message,
                /9:30 AM a 4:00 PM/
            );

            return true;
        }
    );

    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.broker, undefined);

});

//error de conexión con Alpaca.
test('Wheel: maneja correctamente un error de conexión con Alpaca', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            throw new Error('No debería guardar una orden sin respuesta');
        }
    };

    const brokerMock = {
        enviarOrden: async () => {
            throw new Error('No se pudo conectar con Alpaca: fetch failed');
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        () => ejecutar(
            '507f1f77bcf86cd799439011',
            brokerMock
        ),
        error => {

            assert.equal(error.output.statusCode, 502);

            assert.match(
                error.message,
                /Alpaca rechazó la orden/
            );

            assert.match(
                error.message,
                /fetch failed/
            );

            return true;
        }
    );

    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.broker, undefined);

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


//precio actual no disponible
test('Wheel: rechaza consultar el estado cuando no existe precio actual', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            strike: 100,
            prima_cobrada: 5,
            contratos: 1
        }
    ];

    const brokerMock = {
        obtenerSpot: async (tickers) => {
            return {};
        }
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    await assert.rejects(
        () => estadoEnVivo('ciclo-001', brokerMock),
        error => {

            assert.equal(error.output.statusCode, 502);

            assert.match(
                error.message,
                /No se encontró precio actual para AAPL/
            );

            return true;
        }
    );

});


//error de conexión de alpaca
test('Wheel: maneja errores de conexión al consultar precios en Alpaca', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            strike: 100,
            prima_cobrada: 5,
            contratos: 1
        }
    ];

    const brokerMock = {
        obtenerSpot: async () => {
            throw new Error('fetch failed');
        }
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    await assert.rejects(
        () => estadoEnVivo('ciclo-001', brokerMock),
        error => {

            assert.equal(error.output.statusCode, 502);

            assert.match(
                error.message,
                /No se pudo obtener el precio actual de AAPL/
            );

            assert.match(error.message, /fetch failed/);

            return true;
        }
    );

});

//ganancias de Cash-secured put
test('Wheel: calcula correctamente las ganancias de Cash-Secured Put', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            strike: 100,
            prima_cobrada: 5,
            contratos: 2
        }
    ];

    const brokerMock = {
        obtenerSpot: async () => ({
            AAPL: 110
        })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    const resultado = await estadoEnVivo(
        'ciclo-001',
        brokerMock
    );

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.precio_actual, 110);

    assert.equal(resultado.pl_flotante_total, 1000);

    assert.equal(resultado.detalles.length, 1);
    assert.equal(resultado.detalles[0].tipo, 'PUT VENDIDO');
    assert.equal(resultado.detalles[0].valor_actual, 0);
    assert.equal(resultado.detalles[0].ganancia_flotante, 1000);

    assert.match(resultado.mensaje, /¡Estás ganando \$1000\.00!/);

});

//calcular ganancias de acciones
test('Wheel: calcula correctamente las ganancias de acciones', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'ACCIONES',
            estado: 'ABIERTA',
            precio_entrada: 100,
            contratos: 2
        }
    ];

    const brokerMock = {
        obtenerSpot: async () => ({
            AAPL: 110
        })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    const resultado = await estadoEnVivo(
        'ciclo-001',
        brokerMock
    );

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.precio_actual, 110);

    assert.equal(resultado.pl_flotante_total, 2000);

    assert.equal(resultado.detalles.length, 1);
    assert.equal(resultado.detalles[0].tipo, 'ACCIONES');
    assert.equal(resultado.detalles[0].precio_entrada, 100);
    assert.equal(resultado.detalles[0].precio_actual, 110);
    assert.equal(resultado.detalles[0].ganancia_flotante, 2000);

    assert.match(resultado.mensaje, /¡Estás ganando \$2000\.00!/);

});

//ganancias de covered call

test('Wheel: calcula correctamente las ganancias de Covered Call', async (t) => {
    const posiciones = [{
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 110,
        prima_cobrada: 5,
        contratos: 2
    }];

    const brokerMock = {
        obtenerSpot: async () => ({ AAPL: 100 })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    const resultado = await estadoEnVivo('ciclo-001', brokerMock);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.precio_actual, 100);
    assert.equal(resultado.pl_flotante_total, 1000);
    assert.equal(resultado.detalles.length, 1);
    assert.equal(resultado.detalles[0].tipo, 'CALL VENDIDO');
    assert.equal(resultado.detalles[0].valor_actual, 0);
    assert.equal(resultado.detalles[0].ganancia_flotante, 1000);
    assert.match(resultado.mensaje, /¡Estás ganando \$1000\.00!/);
});

//calculo de pérdidas flotantes.
test('Wheel: calcula correctamente las pérdidas de Covered Call', async (t) => {
    const posiciones = [{
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 110,
        prima_cobrada: 5,
        contratos: 2
    }];

    const brokerMock = {
        obtenerSpot: async () => ({ AAPL: 120 })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    const resultado = await estadoEnVivo('ciclo-001', brokerMock);

    assert.equal(resultado.precio_actual, 120);
    assert.equal(resultado.pl_flotante_total, -1000);
    assert.equal(resultado.detalles[0].tipo, 'CALL VENDIDO');
    assert.equal(resultado.detalles[0].valor_actual, 10);
    assert.equal(resultado.detalles[0].ganancia_flotante, -1000);
    assert.match(resultado.mensaje, /Vas perdiendo \$1000\.00/);
});

//calculo de multiples posiciones
test('Wheel: calcula correctamente las ganancias de múltiples posiciones', async (t) => {
    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            strike: 100,
            prima_cobrada: 5,
            contratos: 1
        },
        {
            ticker: 'AAPL',
            tipo_operacion: 'ACCIONES',
            estado: 'ABIERTA',
            precio_entrada: 100,
            contratos: 1
        },
        {
            ticker: 'AAPL',
            tipo_operacion: 'COVERED_CALL',
            estado: 'ABIERTA',
            strike: 115,
            prima_cobrada: 3,
            contratos: 1
        }
    ];

    const brokerMock = {
        obtenerSpot: async () => ({ AAPL: 110 })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    const resultado = await estadoEnVivo('ciclo-001', brokerMock);

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.precio_actual, 110);
    assert.equal(resultado.detalles.length, 3);

    // PUT: 5 * 100 * 1 = 500
    // ACCIONES: (110 - 100) * 100 * 1 = 1000
    // CALL: 3 * 100 * 1 = 300
    assert.equal(resultado.detalles[0].ganancia_flotante, 500);
    assert.equal(resultado.detalles[1].ganancia_flotante, 1000);
    assert.equal(resultado.detalles[2].ganancia_flotante, 300);

    assert.equal(resultado.pl_flotante_total, 1800);
    assert.match(resultado.mensaje, /¡Estás ganando \$1800\.00!/);
});

//analizar() sin proporcionar ningún argumento: 
test('Wheel: analizar utiliza un objeto vacío cuando no recibe argumentos', async () => {
    assert.throws(
        () => analizar(),
        /tipo_operacion inválido/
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

//fecha no valida en la condición:
test('Wheel: analizar rechaza una fecha de vencimiento inválida', () => {
    assert.throws(
        () => analizar({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: 'fecha-invalida',
            prima_cobrada: 5,
            contratos: 1,
            precio_subyacente: 110
        }),
        /El vencimiento debe ser futuro/
    );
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
test('Wheel: crear transforma errores de guardado en BadRequest', async (t) => {

    const guardarOriginal = Posicion.prototype.save;

    t.mock.method(Posicion.prototype, 'save', async function () {
        throw new Error('Error de base de datos');
    });

    await assert.rejects(
        () => crear({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: new Date('2027-01-15'),
            prima_cobrada: 5,
            contratos: 2
        }),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.equal(error.message, 'Error de base de datos');
            return true;
        }
    );
});

//rechazar el avance de una acción inválida
test('Wheel: avanzar rechaza una acción inválida', async (t) => {
    const doc = {
        estado: 'ABIERTA',
        tipo_operacion: 'CASH_SECURED_PUT',
        save: async () => doc
    };

    t.mock.method(mongoose, 'startSession', async () => crearSesionMock());
    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    await assert.rejects(
        avanzar('507f1f77bcf86cd799439011', {
            accion: 'ACCION_INVALIDA'
        }),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /Acción inválida/);
            return true;
        }
    );
});


//filtrar por ticket
test('Wheel: listar filtra por ticker y lo convierte a mayúsculas', async (t) => {
    let filtroRecibido;

    const resultadoEsperado = [{ ticker: 'AAPL' }];

    t.mock.method(Posicion, 'find', (filtro) => {
        filtroRecibido = filtro;

        return {
            sort: async () => resultadoEsperado
        };
    });

    const resultado = await listar({ ticker: 'aapl' });

    assert.deepEqual(filtroRecibido, {
        ticker: 'AAPL',
        tipo_operacion: {
            $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES']
        }
    });

    assert.deepEqual(resultado, resultadoEsperado);
});

//filtrar por estado
test('Wheel: listar filtra por estado y lo convierte a mayúsculas', async (t) => {
    let filtroRecibido;

    const resultadoEsperado = [
        { ticker: 'AAPL', estado: 'ABIERTA' }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {
        filtroRecibido = filtro;

        return {
            sort: async () => resultadoEsperado
        };
    });

    const resultado = await listar({ estado: 'abierta' });

    assert.equal(filtroRecibido.estado, 'ABIERTA');
    assert.deepEqual(resultado, resultadoEsperado);
});


//filtrar por ciclo
test('Wheel: listar filtra correctamente por ciclo_id', async (t) => {
    let filtroRecibido;

    const resultadoEsperado = [
        { ticker: 'AAPL', ciclo_id: 'ciclo-001' }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {
        filtroRecibido = filtro;

        return {
            sort: async () => resultadoEsperado
        };
    });

    const resultado = await listar({ ciclo_id: 'ciclo-001' });

    assert.equal(filtroRecibido.ciclo_id, 'ciclo-001');
    assert.deepEqual(resultado, resultadoEsperado);
});

//utilizar los 3 filtros:
test('Wheel: listar combina correctamente todos los filtros', async (t) => {
    let filtroRecibido;

    const resultadoEsperado = [
        { ticker: 'AAPL', estado: 'ABIERTA', ciclo_id: 'ciclo-001' }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {
        filtroRecibido = filtro;

        return {
            sort: async () => resultadoEsperado
        };
    });

    const resultado = await listar({
        ticker: 'aapl',
        estado: 'abierta',
        ciclo_id: 'ciclo-001'
    });

    assert.equal(filtroRecibido.ticker, 'AAPL');
    assert.equal(filtroRecibido.estado, 'ABIERTA');
    assert.equal(filtroRecibido.ciclo_id, 'ciclo-001');

    assert.deepEqual(resultado, resultadoEsperado);
});


//listar sin filtros:
test('Wheel: listar devuelve resultados cuando no se proporcionan filtros', async (t) => {

    let filtroRecibido;

    const resultadoEsperado = [
        { ticker: 'AAPL', estado: 'ABIERTA' },
        { ticker: 'MSFT', estado: 'CERRADA' }
    ];

    t.mock.method(Posicion, 'find', (filtro) => {
        filtroRecibido = filtro;

        return {
            sort: async () => resultadoEsperado
        };
    });

    const resultado = await listar({});

    assert.deepEqual(filtroRecibido, {
        tipo_operacion: {
            $in: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES']
        }
    });

    assert.deepEqual(resultado, resultadoEsperado);

});

//crear no recibe ningún argumento: 
test('Wheel: crear utiliza un objeto vacío cuando no recibe argumentos', async (t) => {
    let guardado = false;

    t.mock.method(Posicion.prototype, 'save', async function () {
        guardado = true;
        return this;
    });

    const resultado = await crear();

    assert.ok(resultado);
    assert.equal(guardado, true);
});


//objeto vacío sin body
test('Wheel: avanzar utiliza un objeto vacío cuando no recibe body', async (t) => {
    const doc = {
        estado: 'ABIERTA',
        tipo_operacion: 'CASH_SECURED_PUT',
        save: async () => doc
    };

    t.mock.method(mongoose, 'startSession', async () => crearSesionMock());

    t.mock.method(Posicion, 'findById', () => ({
        session: async () => doc
    }));

    await assert.rejects(
        avanzar('507f1f77bcf86cd799439011'),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.match(error.message, /Acción inválida/);
            return true;
        }
    );
});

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

//ejecución exitosa de covered call
test('Wheel: ejecuta correctamente una orden Covered Call en Alpaca', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'COVERED_CALL',
        estado: 'ABIERTA',
        strike: 150,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115C00150000',

        save: async function () {
            return this;
        }
    };

    let ordenEnviada = null;

    const brokerMock = {
        enviarOrden: async (orden) => {
            ordenEnviada = orden;

            return {
                id: 'orden-test-002',
                status: 'accepted'
            };
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    const resultado = await ejecutar(
        '507f1f77bcf86cd799439011',
        brokerMock
    );

    assert.deepEqual(ordenEnviada, {
        symbol: 'AAPL270115C00150000',
        qty: '2',
        side: 'sell',
        type: 'market',
        time_in_force: 'day'
    });

    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(doc.broker.nombre, 'ALPACA');
    assert.equal(doc.broker.orden_id, 'orden-test-002');
    assert.equal(doc.broker.estado_orden, 'accepted');

    assert.equal(
        resultado.message,
        'Orden enviada a Alpaca exitosamente.'
    );

    assert.equal(resultado.estado, 'ENVIADA');
});

//utilizando broker predeterminado, estadoVivo
test('Wheel: ejecutar utiliza el broker predeterminado cuando no recibe mock', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            return this;
        }
    };

    let ordenEnviada = null;

    const brokerMock = {
        enviarOrden: async (orden) => {
            ordenEnviada = orden;

            return {
                id: 'orden-test-003',
                status: 'accepted'
            };
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    t.mock.method(brokers, 'getBroker', () => brokerMock);

    const resultado = await ejecutar(
        '507f1f77bcf86cd799439011'
    );

    assert.ok(ordenEnviada);
    assert.equal(ordenEnviada.symbol, 'AAPL270115P00100000');
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(resultado.orden_id, 'orden-test-003');
});

//broker predeterminado
test('Wheel: estadoEnVivo utiliza el broker predeterminado cuando no recibe mock', async (t) => {

    const posiciones = [
        {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            estado: 'ABIERTA',
            strike: 100,
            prima_cobrada: 5,
            contratos: 2
        }
    ];

    const brokerMock = {
        obtenerSpot: async () => ({
            AAPL: 110
        })
    };

    t.mock.method(Posicion, 'find', async () => posiciones);

    t.mock.method(brokers, 'getBroker', () => brokerMock);

    const resultado = await estadoEnVivo('ciclo-001');

    assert.equal(resultado.ticker, 'AAPL');
    assert.equal(resultado.precio_actual, 110);
    assert.equal(resultado.pl_flotante_total, 1000);

    assert.equal(resultado.detalles.length, 1);
    assert.equal(resultado.detalles[0].tipo, 'PUT VENDIDO');
    assert.equal(resultado.detalles[0].ganancia_flotante, 1000);

    assert.match(resultado.mensaje, /¡Estás ganando \$1000\.00!/);
});

//crear errores de guardado
test('Wheel: crear transforma errores de guardado en BadRequest', async (t) => {

    t.mock.method(Posicion.prototype, 'save', async () => {
        throw new Error('Error de base de datos');
    });

    await assert.rejects(
        () => crear({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: new Date('2027-01-15'),
            prima_cobrada: 5,
            contratos: 2
        }),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.equal(error.message, 'Error de base de datos');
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


//
test('Wheel: crear transforma errores de guardado en BadRequest', async (t) => {

    const errorGuardado = new Error('Error al guardar la posición');

    t.mock.method(Posicion.prototype, 'save', async function () {
        throw errorGuardado;
    });

    await assert.rejects(
        crear({
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: new Date('2027-01-15'),
            prima_cobrada: 5,
            contratos: 2
        }),
        (error) => {
            assert.equal(error.output.statusCode, 400);
            assert.equal(error.message, 'Error al guardar la posición');
            return true;
        }
    );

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

//alpaca sin propiedad.
test('Wheel: maneja un error de Alpaca sin propiedad message', async (t) => {

    const doc = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        estado: 'ABIERTA',
        strike: 100,
        fecha_vencimiento: new Date('2027-01-15'),
        contratos: 2,
        simbolo_occ: 'AAPL270115P00100000',

        save: async function () {
            return this;
        }
    };

    const brokerMock = {
        enviarOrden: async () => {
            throw {};
        }
    };

    t.mock.method(Posicion, 'findById', async () => doc);

    await assert.rejects(
        ejecutar('507f1f77bcf86cd799439011', brokerMock),
        (error) => {
            assert.equal(error.output.statusCode, 502);
            assert.match(error.message, /undefined/);
            return true;
        }
    );

    assert.equal(doc.estado, 'ABIERTA');
});