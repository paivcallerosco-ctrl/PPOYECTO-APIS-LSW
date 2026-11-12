// Pruebas de integración del PMCC (Erick).
// A diferencia de las unitarias (tests/motor.test.js, tests/quant.test.js), aquí NO se
// importan funciones aisladas: se manda una petición HTTP real al servidor y se deja
// recorrer toda la cadena routes -> controllers -> services -> motor F0 (y, en las
// pruebas de guardado, también el modelo y MongoDB).
//
// Requisito antes de correrlas: "npm run dev" debe estar corriendo en otra terminal
// (http://localhost:3020). Las pruebas que guardan en MongoDB se saltan solas si
// /health indica que MongoDB no está conectado.
//
// SEGURIDAD: este archivo NUNCA manda una orden a Alpaca. La única prueba que llama a
// /ejecutar usa una PMCC con primas del MODELO, que la API rechaza (422) antes de
// tocar al broker; además, la prueba verifica esa condición antes de llamar.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import config from '../../src/config/config.js';
import PMCC from '../../src/api/v1/models/pmcc.js';
import { TOKEN } from './ayuda.js';

const api = 'http://localhost:3020/api/v1';
const base = `${api}/estrategias/pmcc`;

// Fechas relativas a hoy: así las pruebas no caducan (analizar rechaza un corto vencido).
const fechaEnDias = (dias) => new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const FECHA_SHORT = fechaEnDias(35);   // corto a ~35 días (objetivo de CLAUDE.md)
const FECHA_LEAPS = fechaEnDias(400);  // LEAPS a más de un año

// Caso real de request/pmcc.http (AAPL, LEAPS 265 / corto 370, primas de mercado).
const casoReal = {
    ticker: 'AAPL',
    precio_subyacente: 343.9,
    k_leaps: 265,
    k_short: 370,
    fecha_leaps: FECHA_LEAPS,
    fecha_short: FECHA_SHORT,
    prima_leaps: 102.0,
    prima_short: 1.95,
    volatilidad: 0.3005,
    tasa_libre_riesgo: 0.05,
};

const enviar = async (ruta, metodo = 'GET', body) => {
    const res = await fetch(`${base}${ruta}`, {
        method: metodo,
        // Token de prueba (firmado con el JWT_SECRET del .env): las rutas que guardan o mandan órdenes lo piden
        headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
};

// Las pruebas que escriben en MongoDB se saltan si el servidor no está conectado.
const mongoListo = async (t) => {
    try {
        const res = await fetch(`${api}/health`);
        if (res.status === 200) return true;
    } catch { /* servidor apagado: la prueba fallará por su cuenta */ }
    t.skip('MongoDB no está conectado (/health no responde 200)');
    return false;
};
// Además del MongoDB, las pruebas que guardan necesitan el token (JWT_SECRET en el .env)
const listo = async (t) => {
    if (!TOKEN) { t.skip('Falta JWT_SECRET en el .env: no se puede firmar el token.'); return false; }
    return mongoListo(t);
};

// Ids de PMCC creadas por estas pruebas, para borrarlas al final (no hay DELETE en la API).
const idsCreados = [];

after(async () => {
    if (!idsCreados.length) return;
    try {
        await mongoose.connect(config.CONNECTION_STRING, { dbName: config.DATABASE });
        await PMCC.deleteMany({ _id: { $in: idsCreados } });
    } catch (error) {
        console.warn('No se pudieron borrar las PMCC de prueba:', idsCreados.join(', '), error.message);
    } finally {
        await mongoose.disconnect();
    }
});

/* ---------- /analizar: no toca la base de datos ---------- */

test('PMCC /analizar: sin ticker/k_leaps/k_short responde 400', async () => {
    const { status } = await enviar('/analizar', 'POST', {});
    assert.equal(status, 400);
});

test('PMCC /analizar: k_leaps mayor que k_short responde 400 (regla de CLAUDE.md)', async () => {
    const { status } = await enviar('/analizar', 'POST', { ...casoReal, k_leaps: 370, k_short: 265 });
    assert.equal(status, 400);
});

test('PMCC /analizar: el LEAPS que vence antes que el corto responde 400', async () => {
    const { status } = await enviar('/analizar', 'POST', {
        ...casoReal, fecha_leaps: FECHA_SHORT, fecha_short: FECHA_LEAPS,
    });
    assert.equal(status, 400);
});

test('PMCC /analizar: ancho menor o igual al débito responde 422', async () => {
    // débito = 120 - 1.95 = 118.05 > ancho (370 - 265 = 105)
    const { status } = await enviar('/analizar', 'POST', { ...casoReal, prima_leaps: 120 });
    assert.equal(status, 422);
});

test('PMCC /analizar: caso real de request/pmcc.http responde 200 y calcula el débito neto', async () => {
    const { status, body } = await enviar('/analizar', 'POST', casoReal);

    assert.equal(status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.ticker, 'AAPL');
    // débito neto = prima_leaps - prima_short = 102.00 - 1.95
    assert.equal(body.data.analisis.debito_neto, 100.05);
    // ancho = k_short - k_leaps = 370 - 265
    assert.equal(body.data.analisis.ancho_strikes, 105);
    // margen = ancho - débito; debe ser positivo (regla de seguridad del PMCC)
    assert.ok(body.data.analisis.margen_ancho_debito > 0);
    // regla de CLAUDE.md: el LEAPS debe tener delta >= 0.80 para sustituir a las acciones
    assert.ok(body.data.piernas[0].griegas.delta >= 0.80);
});

/* ---------- Cuenta (llega hasta el adaptador del broker) ---------- */

test('GET /account: responde 200 (con llaves), 502 (Alpaca no responde) o 503 (sin llaves), nunca 500', async () => {
    const res = await fetch(`${api}/account?broker=alpaca`);
    assert.ok(
        [200, 502, 503].includes(res.status),
        `Se esperaba 200, 502 o 503, llegó ${res.status}`
    );
});

/* ---------- Guardado y ciclo de vida (recorren modelo y MongoDB) ---------- */

test('PMCC POST /: una PMCC que no pasa las reglas no se guarda (400)', async (t) => {
    if (!TOKEN) { t.skip('Falta JWT_SECRET en el .env: no se puede firmar el token.'); return; }
    const { status } = await enviar('/', 'POST', { ...casoReal, k_leaps: 370, k_short: 265 });
    assert.equal(status, 400);
});

test('PMCC POST /: guarda la PMCC en BORRADOR con los símbolos OCC de las dos piernas', async (t) => {
    if (!(await listo(t))) return;

    const { status, body } = await enviar('/', 'POST', casoReal);
    if (body.data?._id) idsCreados.push(body.data._id);

    assert.equal(status, 201);
    assert.equal(body.data.estado, 'BORRADOR');
    assert.equal(body.data.piernas.length, 2);
    for (const pierna of body.data.piernas) {
        // ticker + AAMMDD + C + strike x 1000 en 8 dígitos
        assert.match(pierna.simbolo_occ, /^AAPL\d{6}C\d{8}$/);
        assert.equal(pierna.prima_origen, 'MERCADO');
    }
    assert.equal(body.data.piernas[0].accion, 'COMPRA');
    assert.equal(body.data.piernas[1].accion, 'VENTA');
});

test('PMCC ciclo en BORRADOR: ejecutar con primas del modelo da 422, seguimiento 400 y rolar 409', async (t) => {
    if (!(await listo(t))) return;

    // Sin prima_leaps ni prima_short las primas salen del modelo (MODELO): /ejecutar las rechaza.
    const { prima_leaps, prima_short, ...sinPrimas } = casoReal;
    const creada = await enviar('/', 'POST', sinPrimas);
    if (creada.body.data?._id) idsCreados.push(creada.body.data._id);

    assert.equal(creada.status, 201);
    const id = creada.body.data._id;
    // Candado de seguridad: jamás llamar a /ejecutar si alguna prima es de MERCADO.
    assert.ok(
        creada.body.data.piernas.every((p) => p.prima_origen === 'MODELO'),
        'La PMCC de prueba debe tener primas del MODELO para no mandar una orden real'
    );

    const ejecutar = await enviar(`/${id}/ejecutar`, 'POST');
    assert.equal(ejecutar.status, 422);

    const seguimiento = await enviar(`/${id}/seguimiento`);
    assert.equal(seguimiento.status, 400);
    assert.match(seguimiento.body.message, /No hay orden enviada/);

    const rolar = await enviar(`/${id}/rolar`, 'POST', {});
    assert.equal(rolar.status, 409);
});

test('PMCC /:id/seguimiento: un id que no es ObjectId responde 400', async () => {
    const { status } = await enviar('/no-es-un-id/seguimiento');
    assert.equal(status, 400);
});

test('PMCC /:id/seguimiento: un id válido que no existe responde 404', async (t) => {
    if (!(await listo(t))) return;
    const { status } = await enviar('/000000000000000000000000/seguimiento');
    assert.equal(status, 404);
});