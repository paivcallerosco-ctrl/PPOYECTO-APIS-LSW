// Pruebas del límite de peticiones (src/app.js): las LECTURAS (GET) tienen cupo grande para que la PWA no se bloquee
// sola al abrir Mercado; las ESCRITURAS (POST, login, órdenes) siguen con 150 por minuto.
// Sin MongoDB ni Alpaca: se usan rutas que no existen (404), el límite se aplica antes de las rutas.
// Correr con: npm run test:unit
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.CONNECTION_STRING = 'mongodb://127.0.0.1:9/pruebas?serverSelectionTimeoutMS=200';
process.env.ALPACA_KEY_ID = 'PRUEBA';
process.env.ALPACA_SECRET_KEY = 'PRUEBA';
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.WEBULL_APP_KEY = '';
process.env.WEBULL_APP_SECRET = '';
process.env.IBKR_ACCOUNT_ID = '';

let servidor;
let base;

before(async () => {
    const errorOriginal = console.error;
    const logOriginal = console.log;
    console.error = () => {};
    const { default: app } = await import('../src/app.js');
    await new Promise((r) => { servidor = app.listen(0, r); });
    base = `http://127.0.0.1:${servidor.address().port}/api/v2/ruta-que-no-existe`;
    setTimeout(() => { console.error = errorOriginal; console.log = logOriginal; }, 1000);
});

after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect().catch(() => {});
});

const mandar = async (n, metodo) => {
    const codigos = [];
    for (let i = 0; i < n; i += 50) {
        const lote = await Promise.all(Array.from({ length: Math.min(50, n - i) }, () =>
            fetch(base, { method: metodo, headers: { 'content-type': 'application/json' }, body: metodo === 'GET' ? undefined : '{}' })
                .then(async (r) => { await r.arrayBuffer(); return r.status; })));
        codigos.push(...lote);
    }
    return codigos;
};

test('lecturas: 400 GET en un minuto (más que lo que pide la PWA al abrir Mercado) no reciben 429', async () => {
    const codigos = await mandar(400, 'GET');
    assert.equal(codigos.filter((c) => c === 429).length, 0);
});

test('escrituras: a partir de la 151 en un minuto responde 429 con el mensaje de siempre', async () => {
    const codigos = await mandar(160, 'POST');
    assert.equal(codigos.filter((c) => c === 429).length, 10);
    const r = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '60');
    assert.match((await r.json()).message, /Demasiadas peticiones/);
    // Las lecturas tienen su propio cupo: no se bloquean porque se acabaron las escrituras
    const g = await fetch(base);
    assert.notEqual(g.status, 429);
});
