
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { conectarDB } from '../../src/config/database.config.js';
import Posicion from '../../src/api/v1/models/Posicion.js';

let server;
let baseURL;

const rutaWheel = '/api/v1/estrategias/wheel';

const cicloPrueba = new mongoose.Types.ObjectId().toString();

const datosCSP = {
    ticker: 'TEST',
    tipo_operacion: 'CASH_SECURED_PUT',
    strike: 100,
    fecha_vencimiento: '2099-12-18',
    prima_cobrada: 2,
    contratos: 1,
    fecha_apertura: new Date(),
    ciclo_id: cicloPrueba
};

// Función auxiliar para solicitudes POST
const postJSON = async (ruta, datos) => {
    return fetch(`${baseURL}${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(datos)
    });
};

// Función auxiliar para solicitudes PUT
const putJSON = async (ruta, datos) => {
    return fetch(`${baseURL}${ruta}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(datos)
    });
};

// Preparar base de datos y servidor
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

// Cerrar servidor y limpiar base de datos
test.after(async () => {
    try {
        await Posicion.deleteMany({
            ciclo_id: cicloPrueba
        });
    } finally {
        if (server?.listening) {
            await new Promise((resolve, reject) => {
                server.close(error => {
                    if (error) reject(error);
                    else resolve();
                });
            });
        }

        await mongoose.disconnect();
    }
});

// --------------------------------------------------
// PRUEBAS DE SISTEMA
// --------------------------------------------------

test('PS-W01: The Wheel analiza una operación CSP', async () => {
    const res = await postJSON(`${rutaWheel}/analizar`, {
        ...datosCSP,
        precio_subyacente: 105,
        volatilidad: 0.25
    });

    assert.equal(res.status, 200);

    const resultado = await res.json();

    assert.ok(resultado);
    assert.ok(resultado.data);
});

test('PS-W02: The Wheel crea una posición CSP', async () => {
    const res = await postJSON(rutaWheel, datosCSP);

    assert.equal(res.status, 201);

    const resultado = await res.json();

    assert.ok(resultado.data);
    assert.equal(resultado.data.ticker, 'TEST');
    assert.equal(
        resultado.data.tipo_operacion,
        'CASH_SECURED_PUT'
    );
});

test('PS-W03: The Wheel consulta la posición creada', async () => {
    const res = await fetch(
        `${baseURL}${rutaWheel}?ciclo_id=${cicloPrueba}`
    );

    assert.equal(res.status, 200);

    const resultado = await res.json();

    assert.ok(resultado.data);
    assert.ok(resultado.data.length > 0);

    assert.equal(resultado.data[0].ticker, 'TEST');
});


test('PS-W04: The Wheel expira la posición CSP', async () => {
    const consulta = await fetch(
        `${baseURL}${rutaWheel}?ciclo_id=${cicloPrueba}`
    );

    const posiciones = await consulta.json();

    const posicion = posiciones.data.find(
        p => p.tipo_operacion === 'CASH_SECURED_PUT'
    );

    assert.ok(posicion);

    const res = await putJSON(
        `${rutaWheel}/${posicion._id}/avanzar`,
        { accion: 'EXPIRAR' }
    );

    assert.equal(res.status, 200);

    // Consultar nuevamente la posición mediante la API
    const consultaActualizada = await fetch(
        `${baseURL}${rutaWheel}?ciclo_id=${cicloPrueba}`
    );

    assert.equal(consultaActualizada.status, 200);

    const resultadoActualizado = await consultaActualizada.json();

    const posicionActualizada = resultadoActualizado.data.find(
        p => p._id === posicion._id
    );

    assert.ok(posicionActualizada);
    assert.equal(posicionActualizada.estado, 'EXPIRADA');
});


test('PS-W05: The Wheel consulta el resumen del ciclo', async () => {
    const res = await fetch(
        `${baseURL}${rutaWheel}/ciclos/${cicloPrueba}/resumen`
    );

    assert.equal(res.status, 200);

    const resultado = await res.json();

    assert.ok(resultado.data);
});

test('PS-W06: The Wheel rechaza una operación inválida', async () => {
    const res = await postJSON(`${rutaWheel}/analizar`, {
        ...datosCSP,
        tipo_operacion: 'INVALIDA'
    });

    assert.equal(res.status, 400);
});
