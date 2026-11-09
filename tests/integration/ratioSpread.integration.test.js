import { getGlobalDispatcher } from 'undici';
import RatioSpread from '../../src/api/v1/models/ratioSpread.js';

let posicionAbiertaId;
let posicionPiernasId = null;
let piernaId = null;
let piernaNuevaId = null;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

require('../setup.cjs');

const mongoose = require('mongoose');

const { conectarDB } = require('../../src/config/database.config.js');

const CadenaOpciones = require('../../src/api/v1/models/CadenaOpciones.js').default;

const crearDatosPosicion = () => ({
    ticker: 'AAPL',
    variante: 'RATIO',
    tipo: 'CALL',
    k1: 100,
    k2: 110,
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

let cadenaId;
let posicionId;
let server;
let baseURL;

const app = require('../../src/app.js').default;

const config = require('../../src/config/config.js').default;


console.log('API_URL utilizado:', config.API_URL);

let fechaVencimiento;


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

before(async () => {
    await conectarDB({ pruebas: true });

const fecha = new Date();
fecha.setUTCDate(fecha.getUTCDate() + 45);

fechaVencimiento = fecha.toISOString().slice(0, 10);

const cadena = await CadenaOpciones.create({
    activo_subyacente: {
        ticker: 'AAPL',
        nombre: 'Apple Inc.',
        precio_actual: 105
    },
    fecha_consulta: new Date(),
    fuente: 'MANUAL',
    contratos: [
        {
            tipo: 'CALL',
            strike: 100,
            fecha_vencimiento: new Date(`${fechaVencimiento}T00:00:00.000Z`),
            bid: 8,
            ask: 8.5,
            delta: 0.50,
            iv: 0.25
        },
        {
            tipo: 'CALL',
            strike: 110,
            fecha_vencimiento: new Date(`${fechaVencimiento}T00:00:00.000Z`),
            bid: 3,
            ask: 3.5,
            delta: 0.275,
            iv: 0.25
        },
        {
            tipo: 'PUT',
            strike: 110,
            fecha_vencimiento: new Date(`${fechaVencimiento}T00:00:00.000Z`),
            bid: 8,
            ask: 8.5,
            delta: -0.50,
            iv: 0.25
        },
        {
            tipo: 'PUT',
            strike: 100,
            fecha_vencimiento: new Date(`${fechaVencimiento}T00:00:00.000Z`),
            bid: 3,
            ask: 3.5,
            delta: -0.275,
            iv: 0.25
        }
    ]
});

    cadenaId = cadena._id.toString();
    server = http.createServer(app);

    await new Promise((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address();
    baseURL = `http://127.0.0.1:${address.port}`;
});



const obtenerEndpointPosiciones = () =>
    `${baseURL}${config.API_URL}/estrategias/ratio-spread`;

async function analizar(datos) {
    const response = await fetch(`${baseURL}${endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(datos)
    });

    if (response.status === 404) {
        console.log('Respuesta 404:', await response.clone().text());
    }

    return response;
}


const obtenerEndpointSugerir = () =>
    `${obtenerEndpointPosiciones()}/sugerir`;

const obtenerEndpointAnalizar = () =>
    `${obtenerEndpointPosiciones()}/analizar`;

// 1. Ratio Call
test('POST /analizar - debe calcular un Ratio Call', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosAnalisis('RATIO', 'CALL'))
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(body.data);
    assert.equal(body.data.variante, 'RATIO');
    assert.equal(body.data.tipo_opcion, 'CALL');
    assert.ok(body.data.analisis);
});

// 2. Ratio Put
test('POST /analizar - debe calcular un Ratio Put', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosAnalisis('RATIO', 'PUT'))
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.variante, 'RATIO');
    assert.equal(body.data.tipo_opcion, 'PUT');
    assert.ok(body.data.piernas.length > 0);
});

// 3. Backspread Call
test('POST /analizar - debe calcular un Backspread Call', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosAnalisis('BACKSPREAD', 'CALL'))
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.variante, 'BACKSPREAD');
    assert.equal(body.data.tipo_opcion, 'CALL');
    assert.ok(body.data.analisis);
});

// 4. Backspread Put
test('POST /analizar - debe calcular un Backspread Put', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosAnalisis('BACKSPREAD', 'PUT'))
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.variante, 'BACKSPREAD');
    assert.equal(body.data.tipo_opcion, 'PUT');
    assert.ok(body.data.analisis);
});

// 5. Cuerpo vacío
test('POST /analizar - debe rechazar un cuerpo vacío', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });

    assert.equal(response.status, 400);
});

// 6. Variante inválida
test('POST /analizar - debe rechazar una variante incorrecta', async () => {
    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosAnalisis('INVALIDA', 'CALL'))
    });

    assert.equal(response.status, 400);
});

// 7. Mercado faltante
test('POST /analizar - debe rechazar mercado faltante', async () => {
    const datos = crearDatosAnalisis('RATIO', 'CALL');
    delete datos.mercado;

    const response = await fetch(obtenerEndpointAnalizar(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(datos)
    });

    assert.equal(response.status, 400);
});

// 8. Ruta inexistente
test('POST - debe responder 404 para una ruta inexistente', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/ruta-inexistente`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        }
    );

    assert.equal(response.status, 404);
});

// 9. Sugerir Ratio Call
test('POST /sugerir - debe sugerir un Ratio Call', async () => {
    const response = await fetch(obtenerEndpointSugerir(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ticker: 'AAPL',
            tipo: 'CALL',
            variante: 'RATIO',
            cadena_id: cadenaId,
            mercado: {
                precio_subyacente: 105,
                tasa_libre_riesgo: 0.05
            }
        })
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(body);
});

// 10. Sugerir Ratio Put
test('POST /sugerir - debe sugerir un Ratio Put', async () => {
    const response = await fetch(obtenerEndpointSugerir(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ticker: 'AAPL',
            tipo: 'PUT',
            variante: 'RATIO',
            cadena_id: cadenaId,
            mercado: {
                precio_subyacente: 105
            }
        })
    });

    assert.equal(response.status, 200);
});

// 11. Ticker faltante
test('POST /sugerir - debe rechazar ticker faltante', async () => {
    const response = await fetch(obtenerEndpointSugerir(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            tipo: 'CALL',
            cadena_id: cadenaId
        })
    });

    assert.equal(response.status, 400);
});

// 12. Cadena inexistente
test('POST /sugerir - debe rechazar una cadena inexistente', async () => {
    const response = await fetch(obtenerEndpointSugerir(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ticker: 'AAPL',
            tipo: 'CALL',
            cadena_id: '000000000000000000000000'
        })
    });

    assert.equal(response.status, 404);
});

// 13. Crear posición
test('POST / - debe crear una posición en BORRADOR', async () => {
    const response = await fetch(obtenerEndpointPosiciones(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosPosicion())
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.ok(body.data);
    assert.ok(body.data._id);

    posicionId = String(body.data._id);

    assert.equal(body.data.ticker, 'AAPL');
    assert.equal(body.data.variante, 'RATIO');
    assert.equal(body.data.estado, 'BORRADOR');
});

// 14. Listar posiciones
test('GET / - debe listar las posiciones guardadas', async () => {
    assert.ok(posicionId, 'Debe existir una posición creada');

    const response = await fetch(obtenerEndpointPosiciones());
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(body.data));

    assert.ok(
        body.data.some(p => String(p._id) === posicionId)
    );
});

// 15. Consultar posición por ID
test('GET /:id - debe obtener una posición', async () => {
    assert.ok(posicionId, 'Debe existir una posición creada');

    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`
    );

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(String(body.data._id), posicionId);
});

// 16. Actualizar posición
test('PUT /:id - debe actualizar una posición en BORRADOR', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker: 'MSFT' })
        }
    );

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.ticker, 'MSFT');
    assert.equal(body.data.estado, 'BORRADOR');
});

// 17. Actualizar una posición inexistente
test('PUT /:id - debe responder 404 si la posición no existe', async () => {
    const idInexistente = new mongoose.Types.ObjectId().toString();

    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${idInexistente}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker: 'MSFT' })
        }
    );

    assert.equal(response.status, 404);
});

// 18. Rechazar una actualización sin campos
test('PUT /:id - debe rechazar una actualización sin campos', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        }
    );

    assert.equal(response.status, 400);
});

// 19. Rechazar una actualización con ticker inválido
test('PUT /:id - debe rechazar un ticker inválido', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker: 'TICKER_INVALIDO_123' })
        }
    );

    assert.equal(response.status, 400);
});

// 20. Rechazar un identificador inválido
test('GET /:id - debe rechazar un identificador inválido', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/id-invalido`
    );

    assert.equal(response.status, 400);
});

// 21. Eliminar una posición inexistente
test('DELETE /:id - debe responder 404 si la posición no existe', async () => {
    const idInexistente = new mongoose.Types.ObjectId().toString();

    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${idInexistente}`,
        { method: 'DELETE' }
    );

    assert.equal(response.status, 404);
});

// 22. Eliminar posición
test('DELETE /:id - debe eliminar una posición en BORRADOR', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`,
        { method: 'DELETE' }
    );

    assert.equal(response.status, 200);
});

// 23. Consultar posición eliminada
test('GET /:id - debe responder 404 si la posición fue eliminada', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionId}`
    );

    assert.equal(response.status, 404);
});


// 24. Crear una posición y cambiarla a ABIERTA
test('POST / - debe preparar una posición en estado ABIERTA', async () => {
    const response = await fetch(obtenerEndpointPosiciones(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosPosicion())
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.ok(body.data._id);

    posicionAbiertaId = String(body.data._id);

    // Simular que la posición ya fue abierta
    const actualizada = await RatioSpread.findByIdAndUpdate(
        posicionAbiertaId,
        { estado: 'ABIERTA' },
        { new: true }
    );

    assert.ok(actualizada);
    assert.equal(actualizada.estado, 'ABIERTA');
});

// 25. Rechazar actualización de una posición ABIERTA
test('PUT /:id - debe rechazar la actualización de una posición ABIERTA', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionAbiertaId}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker: 'MSFT' })
        }
    );

    assert.equal(response.status, 409);
});

// 26. Rechazar eliminación de una posición ABIERTA
test('DELETE /:id - debe rechazar la eliminación de una posición ABIERTA', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionAbiertaId}`,
        { method: 'DELETE' }
    );

    assert.equal(response.status, 409);

    // Comprobar que la posición continúa existiendo
    const posicion = await RatioSpread.findById(posicionAbiertaId);

    assert.ok(posicion);
    assert.equal(posicion.estado, 'ABIERTA');
});


// 27. Crear posición para probar las patas
test('POST / - debe crear una posición para administrar sus patas', async () => {
    const response = await fetch(obtenerEndpointPosiciones(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(crearDatosPosicion())
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.ok(body.data._id);
    assert.ok(body.data.piernas.length >= 2);

    posicionPiernasId = String(body.data._id);
    piernaId = String(body.data.piernas[0]._id);
});

// 28. Listar patas
test('GET /:id/piernas - debe listar las patas de una posición', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas`
    );

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(body.data));
    assert.equal(body.data.length, 2);
});

// 29. Obtener una pata
test('GET /:id/piernas/:piernaId - debe obtener una pata específica', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas/${piernaId}`
    );

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(String(body.data._id), piernaId);
});

// 30. Agregar una pata
// 30. Agregar una pata
test('POST /:id/piernas - debe agregar una nueva pata', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                accion: 'COMPRA',
                tipo: 'CALL',
                strike: 120,
                cantidad: 1
            })
        }
    );

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.ok(body.data.pierna);
    assert.equal(body.data.pierna.strike, 120);

    piernaNuevaId = String(body.data.pierna._id);

    assert.ok(piernaNuevaId);
});

// 31. Actualizar una pata
test('PUT /:id/piernas/:piernaId - debe actualizar una pata', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas/${piernaNuevaId}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ strike: 125 })
        }
    );

    const body = await response.json();

    assert.equal(response.status, 200);

    const piernaActualizada = body.data.piernas.find(
        p => String(p._id) === piernaNuevaId
    );

    assert.ok(piernaActualizada);
    assert.equal(piernaActualizada.strike, 125);
});

// 32. Eliminar una pata
test('DELETE /:id/piernas/:piernaId - debe eliminar una pata', async () => {
    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas/${piernaNuevaId}`,
        { method: 'DELETE' }
    );

    const body = await response.json();

    assert.equal(response.status, 200);

    assert.ok(
        !body.data.piernas.some(
            p => String(p._id) === piernaNuevaId
        )
    );
});

// 33. Rechazar una pata inexistente
test('GET /:id/piernas/:piernaId - debe responder 404 si la pata no existe', async () => {
    const idInexistente = new mongoose.Types.ObjectId().toString();

    const response = await fetch(
        `${obtenerEndpointPosiciones()}/${posicionPiernasId}/piernas/${idInexistente}`
    );

    assert.equal(response.status, 404);
});


after(async () => {
    try {
        if (posicionPiernasId) {
            await RatioSpread.deleteOne({ _id: posicionPiernasId });
        }

        if (posicionAbiertaId) {
            await RatioSpread.deleteOne({ _id: posicionAbiertaId });
        }

        if (cadenaId) {
            await CadenaOpciones.deleteOne({ _id: cadenaId });
        }

        if (server) {
            const cierreServidor = new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeAllConnections();
        });

        await cierreServidor;
        }

    console.log('Servidor HTTP cerrado');

    await mongoose.disconnect();
    console.log('MongoDB desconectado');

    await getGlobalDispatcher().close();
    console.log('Cliente HTTP cerrado');

        // Conserva aquí el cierre de servidor,
        // MongoDB y cliente HTTP que ya tienes.
    } catch (error) {
        console.error('Error durante la limpieza:', error);
        throw error;
    }
});

