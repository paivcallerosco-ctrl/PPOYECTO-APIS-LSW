/*import test from 'node:test';
import assert from 'node:assert/strict';

test('Validación de The Wheel: tipo_operacion inválido da 400', async () => {
    const res = await fetch('http://localhost:3020/api/v1/estrategias/wheel/analizar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo_operacion: 'INVALIDA' })
    });
    assert.equal(res.status, 400);
});*/


import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../../src/app.js';

let server;
let baseURL;

const rutaWheel = '/api/v1/estrategias/wheel';

const datosValidos = {
    ticker: 'AAPL',
    tipo_operacion: 'CASH_SECURED_PUT',
    strike: 200,
    fecha_vencimiento: '2099-12-18',
    prima_cobrada: 2,
    contratos: 1,
    precio_subyacente: 205,
    volatilidad: 0.25
};

// Función auxiliar para realizar solicitudes HTTP
const postAnalizar = async (datos) => {
    return fetch(`${baseURL}${rutaWheel}/analizar`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(datos)
    });
};

// Iniciar servidor temporal
test.before(async () => {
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

// Cerrar servidor al terminar
test.after(async () => {
    if (server?.listening) {
        await new Promise((resolve, reject) => {
            server.close(error => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
});

// TEST 1
test('The Wheel: tipo_operacion inválido devuelve 400', async () => {
    const res = await postAnalizar({
        ...datosValidos,
        tipo_operacion: 'INVALIDA'
    });

    assert.equal(res.status, 400);
});

// TEST 2
test('The Wheel: Cash Secured Put válido devuelve 200', async () => {
    const res = await postAnalizar(datosValidos);

    assert.equal(res.status, 200);

    const body = await res.json();
    assert.ok(body);
});

// TEST 3
test('The Wheel: Covered Call válido devuelve 200', async () => {
    const res = await postAnalizar({
        ...datosValidos,
        tipo_operacion: 'COVERED_CALL'
    });

    assert.equal(res.status, 200);

    const body = await res.json();
    assert.ok(body);
});

// TEST 4
test('The Wheel: strike igual a cero devuelve 400', async () => {
    const res = await postAnalizar({
        ...datosValidos,
        strike: 0
    });

    assert.equal(res.status, 400);
});

// TEST 5
test('The Wheel: fecha vencida devuelve 400', async () => {
    const res = await postAnalizar({
        ...datosValidos,
        fecha_vencimiento: '2020-01-01'
    });

    assert.equal(res.status, 400);
});

// TEST 6
test('The Wheel: contratos decimales devuelve 400', async () => {
    const res = await postAnalizar({
        ...datosValidos,
        contratos: 1.5
    });

    assert.equal(res.status, 400);
});

// TEST 7
test('The Wheel: ruta inexistente devuelve 404', async () => {
    const res = await fetch(
        `${baseURL}${rutaWheel}/ruta-inexistente`
    );

    assert.equal(res.status, 404);
});
