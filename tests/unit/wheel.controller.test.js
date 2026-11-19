
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as WheelService from '../../src/api/v1/services/wheel.service.js';

import {
    analizar,
    crear,
    listar,
    avanzar,
    resumen,
    ejecutar,
    estadoEnVivo
} from '../../src/api/v1/controllers/wheel.controller.js';

// Construye una respuesta simulada de Express
const crearResponse = () => {
    const res = {
        statusCode: null,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };

    return res;
};

// --------------------------------------------------
// RESUMEN
// --------------------------------------------------

test('resumen - debe responder 200 cuando el servicio obtiene el resumen', async (t) => {
    const resultado = {
        ciclo_id: 'ciclo123',
        posiciones: [],
        primas_totales: 150
    };

    t.mock.method(WheelService, 'resumenCiclo', async () => resultado);

    const req = {
        params: { ciclo_id: 'ciclo123' }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await resumen(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Resumen del ciclo.');
    assert.deepEqual(res.body.data, resultado);
});

test('resumen - debe enviar el error a next cuando el servicio falla', async (t) => {
    const errorEsperado = new Error('Error al obtener el resumen');

    t.mock.method(WheelService, 'resumenCiclo', async () => {
        throw errorEsperado;
    });

    const req = {
        params: { ciclo_id: 'ciclo123' }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await resumen(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// EJECUTAR
// --------------------------------------------------

test('ejecutar - debe responder 200 cuando la orden se procesa correctamente', async (t) => {
    const resultado = {
        order_id: 'orden123',
        status: 'accepted'
    };

    t.mock.method(WheelService, 'ejecutar', async () => resultado);

    const req = {
        params: { id: 'id123' }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await ejecutar(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Orden enviada al broker.');
    assert.deepEqual(res.body.data, resultado);
});

test('ejecutar - debe enviar el error a next cuando falla la ejecución', async (t) => {
    const errorEsperado = new Error('Error al ejecutar la orden');

    t.mock.method(WheelService, 'ejecutar', async () => {
        throw errorEsperado;
    });

    const req = {
        params: { id: 'id123' }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await ejecutar(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// ESTADO EN VIVO
// --------------------------------------------------

test('estadoEnVivo - debe responder 200 cuando obtiene el estado del ciclo', async (t) => {
    const resultado = {
        ciclo_id: 'ciclo123',
        pnl: 250,
        posiciones: []
    };

    t.mock.method(WheelService, 'estadoEnVivo', async () => resultado);

    const req = {
        params: { ciclo_id: 'ciclo123' }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await estadoEnVivo(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Estado en vivo calculado.');
    assert.deepEqual(res.body.data, resultado);
});

test('estadoEnVivo - debe enviar el error a next cuando falla el cálculo', async (t) => {
    const errorEsperado = new Error('Error al calcular el estado en vivo');

    t.mock.method(WheelService, 'estadoEnVivo', async () => {
        throw errorEsperado;
    });

    const req = {
        params: { ciclo_id: 'ciclo123' }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await estadoEnVivo(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// ANALIZAR
// --------------------------------------------------

test('analizar - debe responder 200 cuando el análisis se calcula correctamente', (t) => {
    const resultado = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        prima_neta: 142,
        riesgo_maximo: 33858
    };

    t.mock.method(WheelService, 'analizar', () => resultado);

    const req = {
        body: {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT'
        }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    analizar(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Análisis de The Wheel calculado.');
    assert.deepEqual(res.body.data, resultado);
});

test('analizar - debe enviar el error a next cuando falla el análisis', (t) => {
    const errorEsperado = new Error('Error al calcular el análisis');

    t.mock.method(WheelService, 'analizar', () => {
        throw errorEsperado;
    });

    const req = {
        body: {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT'
        }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    analizar(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// CREAR
// --------------------------------------------------

test('crear - debe responder 201 cuando la posición se crea correctamente', async (t) => {
    const resultado = {
        _id: 'posicion123',
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT'
    };

    t.mock.method(WheelService, 'crear', async () => resultado);

    const req = {
        body: {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT'
        }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await crear(req, res, next);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.message, 'Posición creada.');
    assert.deepEqual(res.body.data, resultado);
});

test('crear - debe enviar el error a next cuando falla la creación', async (t) => {
    const errorEsperado = new Error('Error al crear la posición');

    t.mock.method(WheelService, 'crear', async () => {
        throw errorEsperado;
    });

    const req = {
        body: {
            ticker: 'AAPL',
            tipo_operacion: 'CASH_SECURED_PUT'
        }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await crear(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// LISTAR
// --------------------------------------------------

test('listar - debe responder 200 cuando obtiene las posiciones', async (t) => {
    const resultado = [
        {
            _id: 'posicion123',
            ticker: 'AAPL'
        },
        {
            _id: 'posicion456',
            ticker: 'MSFT'
        }
    ];

    t.mock.method(WheelService, 'listar', async () => resultado);

    const req = {
        query: {
            ticker: 'AAPL'
        }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await listar(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Posiciones obtenidas.');
    assert.deepEqual(res.body.data, resultado);
});

test('listar - debe enviar el error a next cuando falla la consulta', async (t) => {
    const errorEsperado = new Error('Error al obtener las posiciones');

    t.mock.method(WheelService, 'listar', async () => {
        throw errorEsperado;
    });

    const req = {
        query: {}
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await listar(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});

// --------------------------------------------------
// AVANZAR
// --------------------------------------------------

test('avanzar - debe responder 200 cuando el ciclo avanza correctamente', async (t) => {
    const resultado = {
        _id: 'posicion123',
        ticker: 'AAPL',
        estado: 'ASIGNADA'
    };

    t.mock.method(WheelService, 'avanzar', async () => resultado);

    const req = {
        params: {
            id: 'posicion123'
        },
        body: {
            accion: 'ASIGNAR'
        }
    };

    const res = crearResponse();
    const next = (error) => {
        throw error;
    };

    await avanzar(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Ciclo avanzado.');
    assert.deepEqual(res.body.data, resultado);
});

test('avanzar - debe enviar el error a next cuando falla el avance', async (t) => {
    const errorEsperado = new Error('Error al avanzar el ciclo');

    t.mock.method(WheelService, 'avanzar', async () => {
        throw errorEsperado;
    });

    const req = {
        params: {
            id: 'posicion123'
        },
        body: {
            accion: 'ASIGNAR'
        }
    };

    const res = crearResponse();
    let errorRecibido;

    const next = (error) => {
        errorRecibido = error;
    };

    await avanzar(req, res, next);

    assert.equal(errorRecibido, errorEsperado);
});