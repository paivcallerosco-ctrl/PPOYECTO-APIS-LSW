
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { conectarDB } from '../../src/config/database.config.js';
import Posicion from '../../src/api/v1/models/Posicion.js';

let server;
let baseURL;

// Conexión exclusiva a la base de pruebas
test.before(async () => {
    await conectarDB({ pruebas: true });

    server = http.createServer(app);

    await new Promise((resolve, reject) => {
        server.once('error', reject);

        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            baseURL = `http://127.0.0.1:${address.port}`;
            resolve();
        });
    });
});

// Cerrar servidor y conexión
test.after(async () => {
    if (server?.listening) {
        await new Promise((resolve, reject) => {
            server.close(error => {
                if (error) reject(error);
                else resolve();
            });
        });
    }

    await mongoose.disconnect();
});


// TEST 1: Crear una posición CSP
test('The Wheel: crea una posición CSP y la guarda en MongoDB', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    ticker: 'TEST',
                    tipo_operacion: 'CASH_SECURED_PUT',
                    strike: 100,
                    fecha_vencimiento: '2099-12-18',
                    prima_cobrada: 2,
                    contratos: 1,
                    fecha_apertura: new Date(),
                    ciclo_id: cicloPrueba
                })
            }
        );

        assert.equal(res.status, 201);

        const posicion = await Posicion.findOne({
            ciclo_id: cicloPrueba
        });

        assert.ok(posicion, 'La posición debe existir en MongoDB');
        assert.equal(posicion.ticker, 'TEST');
        assert.equal(posicion.tipo_operacion, 'CASH_SECURED_PUT');
        assert.equal(posicion.estado, 'ABIERTA');
        assert.equal(posicion.strike, 100);

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 2: Consultar posiciones
test('The Wheel: consulta las posiciones guardadas en MongoDB', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        await Posicion.create({
            ticker: 'TEST',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel?ciclo_id=${cicloPrueba}`
        );

        assert.equal(res.status, 200);

        const resultado = await res.json();

        assert.ok(resultado);
        assert.equal(resultado.data.length, 1);
        assert.equal(resultado.data[0].ticker, 'TEST');

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 3: Expirar una posición
test('The Wheel: expira una posición y actualiza MongoDB', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        const posicion = await Posicion.create({
            ticker: 'TSTEXP',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel/${posicion._id}/avanzar`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    accion: 'EXPIRAR'
                })
            }
        );

        assert.equal(res.status, 200);

        const posicionActualizada = await Posicion.findById(
            posicion._id
        );

        assert.ok(posicionActualizada);
        assert.equal(posicionActualizada.estado, 'EXPIRADA');

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 4: Asignar CSP y crear posición de ACCIONES
test('The Wheel: asigna una CSP y crea una posición de ACCIONES', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        const posicionCSP = await Posicion.create({
            ticker: 'TSTASG',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel/${posicionCSP._id}/avanzar`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    accion: 'ASIGNAR'
                })
            }
        );

        assert.equal(res.status, 200);

        const cspActualizada = await Posicion.findById(
            posicionCSP._id
        );

        assert.equal(cspActualizada.estado, 'ASIGNADA');

        const acciones = await Posicion.findOne({
            ciclo_id: cicloPrueba,
            tipo_operacion: 'ACCIONES'
        });

        assert.ok(acciones, 'Debe crearse una posición de ACCIONES');
        assert.equal(acciones.ticker, 'TSTASG');
        assert.equal(acciones.estado, 'ABIERTA');
        assert.equal(acciones.contratos, 1);
        assert.equal(acciones.precio_entrada, 98);

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 5: Ejercer Covered Call
test('The Wheel: ejerce Covered Call y cierra las acciones asociadas', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        // Crear posición de acciones
        const acciones = await Posicion.create({
            ticker: 'TSTEXE',
            tipo_operacion: 'ACCIONES',
            contratos: 1,
            precio_entrada: 98,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            primas_totales: 200
        });

        // Crear posición Covered Call
        const coveredCall = await Posicion.create({
            ticker: 'TSTEXE',
            tipo_operacion: 'COVERED_CALL',
            strike: 105,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel/${coveredCall._id}/avanzar`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    accion: 'EJERCER'
                })
            }
        );

        assert.equal(res.status, 200);

        const callActualizado = await Posicion.findById(
            coveredCall._id
        );

        const accionesActualizadas = await Posicion.findById(
            acciones._id
        );

        assert.equal(callActualizado.estado, 'CERRADA');
        assert.equal(accionesActualizadas.estado, 'CERRADA');

        assert.ok(callActualizado.fecha_cierre);
        assert.ok(accionesActualizadas.fecha_cierre);

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 6: ID inexistente
test('The Wheel: devuelve 404 cuando la posición no existe', async () => {
    const idInexistente = new mongoose.Types.ObjectId().toString();

    const res = await fetch(
        `${baseURL}/api/v1/estrategias/wheel/${idInexistente}/avanzar`,
        {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                accion: 'EXPIRAR'
            })
        }
    );

    assert.equal(res.status, 404);
});


// TEST 7: ID inválido
test('The Wheel: devuelve 400 cuando el ID es inválido', async () => {
    const res = await fetch(
        `${baseURL}/api/v1/estrategias/wheel/id-invalido/avanzar`,
        {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                accion: 'EXPIRAR'
            })
        }
    );

    assert.equal(res.status, 400);
});


// TEST 8: Intentar expirar una posición cerrada
test('The Wheel: rechaza expirar una posición que ya está cerrada', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        const posicion = await Posicion.create({
            ticker: 'TSTERR',
            tipo_operacion: 'CASH_SECURED_PUT',
            strike: 100,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'EXPIRADA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel/${posicion._id}/avanzar`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    accion: 'EXPIRAR'
                })
            }
        );

        assert.equal(res.status, 400);

        const posicionActualizada = await Posicion.findById(
            posicion._id
        );

        assert.equal(posicionActualizada.estado, 'EXPIRADA');

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});


// TEST 9: Ejercer Covered Call sin acciones abiertas
test('The Wheel: rechaza ejercer Covered Call sin acciones abiertas', async () => {
    const cicloPrueba = new mongoose.Types.ObjectId().toString();

    try {
        const coveredCall = await Posicion.create({
            ticker: 'TSTERR',
            tipo_operacion: 'COVERED_CALL',
            strike: 105,
            fecha_vencimiento: '2099-12-18',
            prima_cobrada: 2,
            contratos: 1,
            fecha_apertura: new Date(),
            estado: 'ABIERTA',
            ciclo_id: cicloPrueba,
            costo_base_ajustado: 98,
            primas_totales: 200
        });

        const res = await fetch(
            `${baseURL}/api/v1/estrategias/wheel/${coveredCall._id}/avanzar`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    accion: 'EJERCER'
                })
            }
        );

        assert.equal(res.status, 400);

        const callActualizado = await Posicion.findById(
            coveredCall._id
        );

        assert.equal(callActualizado.estado, 'ABIERTA');

    } finally {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    }
});
