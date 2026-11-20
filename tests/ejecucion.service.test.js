
import test from 'node:test';
import assert from 'node:assert/strict';
import boom from '@hapi/boom';

import RatioSpread from '../../src/api/v2/models/ratioSpread.js';
import * as brokers from '../../src/api/v2/services/brokers/index.js';

import {
    ejecutar,
    seguimiento
} from '../../src/api/v2/services/ejecucion.service.js';

const ID_VALIDO = '507f1f77bcf86cd799439011';

const crearDocumento = (datos = {}) => ({
    _id: ID_VALIDO,
    estado: 'BORRADOR',
    ticker: 'AAPL',
    piernas: [
        {
            accion: 'COMPRA',
            tipo: 'CALL',
            strike: 100,
            cantidad: 1,
            simbolo_occ: 'AAPL271217C00100000'
        },
        {
            accion: 'VENTA',
            tipo: 'CALL',
            strike: 110,
            cantidad: 2,
            simbolo_occ: 'AAPL271217C00110000'
        }
    ],
    broker: {},
    mercado: {
        precio_subyacente: 105
    },
    analisis: {
        credito_neto: 100
    },
    seguimiento: [],
    save: async function () {
        return this;
    },
    ...datos
});

const simularDocumento = (t, documento) => {
    t.mock.method(RatioSpread, 'findById', async () => documento);
    // Candado de ordenSegura.service.js (apartar / liberar): sin base de datos, el candado siempre se consigue.
    t.mock.method(RatioSpread, 'findOneAndUpdate', async () => documento);
    t.mock.method(RatioSpread, 'updateOne', async () => ({ acknowledged: true }));
};

const simularBroker = (t, broker) => {
    t.mock.method(brokers, 'getBroker', (nombre) => {
        assert.equal(nombre ?? 'alpaca', 'alpaca');
        return broker;
    });
    // El seguimiento usa el broker guardado en la posición (posiciones sin nombre cuentan como Alpaca).
    t.mock.method(brokers, 'getBrokerDeOrden', () => broker);
};

// --------------------------------------------------
// CARGA Y VALIDACIONES
// --------------------------------------------------

test('Ejecución: rechaza un identificador inválido', async () => {
    await assert.rejects(
        () => ejecutar('id-invalido'),
        error => error.output?.statusCode === 400
    );
});

test('Ejecución: rechaza una posición inexistente', async (t) => {
    simularDocumento(t, null);

    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => error.output?.statusCode === 404
    );
});

test('Ejecución: rechaza una posición que no está en BORRADOR', async (t) => {
    const documento = crearDocumento({
        estado: 'ABIERTA'
    });

    simularDocumento(t, documento);

    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => error.output?.statusCode === 409
    );
});

test('Ejecución: rechaza una posición que no tiene exactamente dos patas', async (t) => {
    const documento = crearDocumento({
        piernas: []
    });

    simularDocumento(t, documento);

    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => error.output?.statusCode === 400
    );
});

test('Ejecución: rechaza una pata sin símbolo OCC', async (t) => {
    const documento = crearDocumento();

    documento.piernas[0].simbolo_occ = null;

    simularDocumento(t, documento);

    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => {
            assert.equal(error.output?.statusCode, 400);
            assert.match(error.message, /no tiene símbolo OCC/);
            return true;
        }
    );
});

// --------------------------------------------------
// ENVÍO DE ORDEN
// --------------------------------------------------

test('Ejecución: envía la orden y actualiza la posición', async (t) => {
    const documento = crearDocumento();

    let ordenRecibida;
    let guardado = false;

    documento.save = async function () {
        guardado = true;
        return this;
    };

    simularDocumento(t, documento);

    simularBroker(t, {
        enviarOrden: async (orden) => {
            ordenRecibida = orden;

            return {
                id: 'order-unit-001',
                status: 'accepted'
            };
        }
    });

    const resultado = await ejecutar(ID_VALIDO);

    assert.equal(ordenRecibida.order_class, 'mleg');
    assert.equal(ordenRecibida.qty, '1');
    assert.equal(ordenRecibida.type, 'market');
    assert.equal(ordenRecibida.time_in_force, 'day');

    assert.equal(ordenRecibida.legs.length, 2);

    assert.equal(ordenRecibida.legs[0].side, 'buy');
    assert.equal(ordenRecibida.legs[0].position_intent, 'buy_to_open');
    assert.equal(ordenRecibida.legs[0].ratio_qty, '1');

    assert.equal(ordenRecibida.legs[1].side, 'sell');
    assert.equal(ordenRecibida.legs[1].position_intent, 'sell_to_open');
    assert.equal(ordenRecibida.legs[1].ratio_qty, '2');

    assert.equal(resultado.estado, 'ENVIADA');
    assert.equal(resultado.orden_id, 'order-unit-001');

    assert.equal(documento.estado, 'ENVIADA');
    assert.equal(documento.broker.nombre, 'ALPACA');
    assert.equal(documento.broker.estado_orden, 'accepted');
    assert.equal(guardado, true);
});

test('Ejecución: un rechazo por fondos se regresa como 422 y la posición sigue en BORRADOR', async (t) => {
    const documento = crearDocumento();

    simularDocumento(t, documento);

    const errorBroker = boom.badGateway(
        'Alpaca: insufficient buying power'
    );

    simularBroker(t, {
        enviarOrden: async () => {
            throw errorBroker;
        }
    });

    // ordenSegura.service.js traduce el rechazo: falta de fondos = problema de la cuenta → 422 con el motivo del broker
    // (spec ejecucion-ordenes, "Errores del broker"). La posición no cambia de BORRADOR.
    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => error.isBoom && error.output.statusCode === 422 && error.message.includes('insufficient buying power')
    );

    assert.equal(documento.estado, 'BORRADOR');
});

// --------------------------------------------------
// RECHAZO POR OPCIONES DESCUBIERTAS
// --------------------------------------------------

test('Ejecución: convierte el rechazo uncovered en HTTP 400', async (t) => {
    const documento = crearDocumento();

    let guardado = false;

    documento.save = async function () {
        guardado = true;
        return this;
    };

    simularDocumento(t, documento);

    simularBroker(t, {
        enviarOrden: async () => {
            throw boom.badGateway(
                'Alpaca: uncovered options are not allowed'
            );
        }
    });

    await assert.rejects(
        () => ejecutar(ID_VALIDO),
        error => {
            assert.equal(error.output?.statusCode, 400);
            assert.match(error.message, /naked options/);
            return true;
        }
    );

    assert.equal(documento.estado, 'BORRADOR');
    assert.equal(documento.broker.estado_orden, 'RECHAZADA_POR_BROKER');
    assert.equal(documento.broker.orden_id, null);
    assert.equal(guardado, true);
});

// --------------------------------------------------
// SEGUIMIENTO
// --------------------------------------------------

test('Seguimiento: rechaza una posición inexistente', async (t) => {
    simularDocumento(t, null);

    await assert.rejects(
        () => seguimiento(ID_VALIDO),
        error => error.output?.statusCode === 404
    );
});

test('Seguimiento: rechaza una posición sin orden enviada', async (t) => {
    const documento = crearDocumento();

    simularDocumento(t, documento);

    await assert.rejects(
        () => seguimiento(ID_VALIDO),
        error => error.output?.statusCode === 400
    );
});

test('Seguimiento: devuelve una orden que sigue pendiente', async (t) => {
    const documento = crearDocumento({
        estado: 'ENVIADA',
        broker: {
            orden_id: 'order-unit-002'
        }
    });

    simularDocumento(t, documento);

    simularBroker(t, {
        consultarOrden: async (id) => {
            assert.equal(id, 'order-unit-002');

            return {
                id,
                status: 'accepted'
            };
        }
    });

    const resultado = await seguimiento(ID_VALIDO);

    assert.equal(resultado.estado, 'ENVIADA');
    assert.equal(resultado.llenado, false);
    assert.equal(resultado.orden_alpaca.status, 'accepted');
});

test('Seguimiento: cambia a ABIERTA cuando la orden se llena', async (t) => {
    const documento = crearDocumento({
        estado: 'ENVIADA',
        broker: {
            orden_id: 'order-unit-003'
        }
    });

    let guardado = false;

    documento.save = async function () {
        guardado = true;
        return this;
    };

    simularDocumento(t, documento);

    simularBroker(t, {
        consultarOrden: async () => ({
            id: 'order-unit-003',
            status: 'filled',
            filled_avg_price: '2.45'
        })
    });

    const resultado = await seguimiento(ID_VALIDO);

    assert.equal(resultado.estado, 'ABIERTA');
    assert.equal(resultado.llenado, true);
    assert.equal(resultado.precio_ejecucion, 2.45);

    assert.equal(documento.estado, 'ABIERTA');
    assert.equal(documento.broker.estado_orden, 'FILLED');
    assert.equal(documento.broker.precio_ejecucion, 2.45);

    assert.equal(documento.seguimiento.length, 1);
    assert.equal(guardado, true);
});

test('Seguimiento: no duplica el registro si la posición ya está ABIERTA', async (t) => {
    const documento = crearDocumento({
        estado: 'ABIERTA',
        broker: {
            orden_id: 'order-unit-004',
            estado_orden: 'FILLED',
            precio_ejecucion: 2.45
        },
        seguimiento: [
            {
                precio_subyacente: 105,
                pl_real: 0,
                pl_previsto: 100
            }
        ]
    });

    let guardado = false;

    documento.save = async function () {
        guardado = true;
        return this;
    };

    simularDocumento(t, documento);

    simularBroker(t, {
        consultarOrden: async () => ({
            id: 'order-unit-004',
            status: 'filled',
            filled_avg_price: '2.45'
        })
    });

    const resultado = await seguimiento(ID_VALIDO);

    assert.equal(resultado.estado, 'ABIERTA');
    assert.equal(resultado.llenado, true);
    assert.equal(documento.seguimiento.length, 1);
    assert.equal(guardado, false);
});


test('Seguimiento: utiliza cero cuando no hay crédito neto previsto', async (t) => {
    const documento = crearDocumento({
        estado: 'ENVIADA',
        broker: {
            orden_id: 'order-unit-005'
        },
        analisis: {
            credito_neto: 0
        }
    });

    simularDocumento(t, documento);

    simularBroker(t, {
        consultarOrden: async () => ({
            id: 'order-unit-005',
            status: 'filled',
            filled_avg_price: '2.45'
        })
    });

    const resultado = await seguimiento(ID_VALIDO);

    assert.equal(resultado.llenado, true);
    assert.equal(documento.estado, 'ABIERTA');
    assert.equal(documento.seguimiento.length, 1);
    assert.equal(documento.seguimiento[0].pl_previsto, 0);
});


