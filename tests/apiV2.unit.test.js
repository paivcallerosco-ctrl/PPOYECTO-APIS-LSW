// Pruebas de las VERSIONES de la API: /api/v2 tiene todo lo actual (las 4 estrategias, datos en vivo, brokers,
// usuarios, catálogos) y /api/v1 quedó como la versión anterior (solo bienvenida, /health y /auth).
// Sin MongoDB ni Alpaca reales. Correr con: npm run test:unit
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';

process.env.CONNECTION_STRING = 'mongodb://127.0.0.1:9/pruebas?serverSelectionTimeoutMS=200';
process.env.ALPACA_KEY_ID = 'PRUEBA';
process.env.ALPACA_SECRET_KEY = 'PRUEBA';
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.WEBULL_APP_KEY = '';
process.env.WEBULL_APP_SECRET = '';
process.env.IBKR_ACCOUNT_ID = '';

const TOKEN = jwt.sign({ sub: 'u1', email: 'prueba@mail.com', nombre: 'Prueba', db: 'supabase' }, 'secreto-solo-para-pruebas', { expiresIn: '1h' });

let servidor;
let base;
let swaggerV1;
let swaggerV2;

before(async () => {
    const errorOriginal = console.error;
    console.error = () => {}; // el intento de conexión a Mongo imprime un error esperado
    const { default: app } = await import('../src/app.js');
    ({ swaggerSpec: swaggerV1 } = await import('../src/api/v1/docs/swagger.js'));
    ({ swaggerSpecV2: swaggerV2 } = await import('../src/api/v2/docs/swagger.js'));
    await new Promise((r) => { servidor = app.listen(0, r); });
    base = `http://127.0.0.1:${servidor.address().port}`;
    setTimeout(() => { console.error = errorOriginal; }, 1000);
});

after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect().catch(() => {});
});

const pedir = async (ruta, { method = 'GET', body, token } = {}) => {
    const res = await fetch(`${base}${ruta}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* HTML */ }
    return { status: res.status, json, texto };
};

// Una petición GET de lectura de cada estrategia (y de lo demás que se movió). Sin Mongo pueden dar 200, 4xx o 5xx,
// lo que importa aquí es que la RUTA exista en v2 (no 404 "Ruta no encontrada") y ya no en v1.
const RUTAS_MOVIDAS = [
    '/estrategias/wheel', '/estrategias/pmcc', '/estrategias/ratio-spread', '/estrategias/gamma-scalping',
    '/recomendaciones?ticker=AAPL', '/posiciones', '/etiquetas', '/underlyings', '/brokers', '/sp/json',
];

test('GET /api/v1 y GET /api/v2 responden su bienvenida', async () => {
    assert.equal((await pedir('/api/v1')).status, 200);
    const v2 = await pedir('/api/v2');
    assert.equal(v2.status, 200);
    assert.match(v2.texto, /\/api\/v2\/api-docs/);
});

test('Swagger: v2 documenta todo lo actual; v1 solo health y auth', async () => {
    assert.equal((await pedir('/api/v1/api-docs/')).status, 200);
    assert.equal((await pedir('/api/v2/api-docs/')).status, 200);
    assert.equal(swaggerV2.info.version, '2.0.0');
    assert.match(swaggerV2.servers[0].url, /\/api\/v2$/);
    for (const p of ['/estrategias/wheel/analizar', '/estrategias/pmcc/analizar', '/estrategias/ratio-spread/analizar',
        '/estrategias/gamma-scalping/analizar', '/recomendaciones', '/auth', '/health']) {
        assert.ok(swaggerV2.paths[p], `falta ${p} en el Swagger de v2`);
    }
    assert.deepEqual(Object.keys(swaggerV1.paths).sort(), ['/auth', '/auth/yo', '/health']);
});

test('GET /api/v2/sp/json regresa el contrato de v2', async () => {
    const r = await pedir('/api/v2/sp/json');
    assert.equal(r.status, 200);
    assert.equal(r.json.info.version, '2.0.0');
});

test('las rutas movidas existen en v2 y en v1 dan 404 con el aviso de usar /api/v2', async () => {
    for (const ruta of RUTAS_MOVIDAS) {
        const v2 = await pedir(`/api/v2${ruta}`, { token: TOKEN });
        assert.ok(!(v2.status === 404 && /Ruta no encontrada/.test(v2.json?.message ?? '')), `v2${ruta} no existe`);
        const v1 = await pedir(`/api/v1${ruta}`, { token: TOKEN });
        assert.equal(v1.status, 404, `v1${ruta} todavía responde`);
        assert.match(v1.json.message, /Ahora está en \/api\/v2/);
    }
});

test('v1 conserva /health y /auth (y /auth valida igual que v2)', async () => {
    assert.equal((await pedir('/api/v1/health')).status, 503); // sin Mongo: 503 con el detalle
    assert.equal((await pedir('/api/v2/health')).status, 503);
    assert.equal((await pedir('/api/v1/auth', { method: 'POST', body: {} })).status, 400);
    assert.equal((await pedir('/api/v2/auth', { method: 'POST', body: {} })).status, 400);
    assert.equal((await pedir('/api/v1/auth/yo', { token: TOKEN })).status, 200);
    assert.equal((await pedir('/api/v2/auth/yo', { token: TOKEN })).status, 200);
});

test('v2 protege las escrituras: guardar un PMCC o un Wheel sin token → 401', async () => {
    assert.equal((await pedir('/api/v2/estrategias/pmcc', { method: 'POST', body: { ticker: 'AAPL' } })).status, 401);
    assert.equal((await pedir('/api/v2/estrategias/wheel', { method: 'POST', body: { ticker: 'AAPL' } })).status, 401);
});

// Si MongoDB no está (sin internet o sin DNS), las rutas que usan la base responden rápido un 503 con el motivo,
// en vez de un 500 genérico a los 10 s (la PWA reintentaba ese 500 y la gráfica se quedaba "Cargando...").
test('v2: con MongoDB caído /underlyings responde 503 claro en menos de 6 s', async () => {
    const inicio = Date.now();
    const r = await pedir('/api/v2/underlyings');
    const ms = Date.now() - inicio;
    assert.equal(r.status, 503);
    assert.match(r.json.message, /MongoDB\) no está conectada/);
    assert.ok(ms < 6000, `tardó ${ms} ms`);
});
