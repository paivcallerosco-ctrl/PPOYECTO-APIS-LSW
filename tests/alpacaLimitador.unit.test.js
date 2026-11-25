// Pruebas de la fila única de Alpaca (services/brokers/alpacaLimitador.js) sin red y sin esperar de verdad:
// fetch, el reloj y "dormir" son de mentira, así cada prueba corre en milisegundos.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearLimitador, esperaDe429 } from '../src/api/v2/services/brokers/alpacaLimitador.js';

// relojFalso: dormir(ms) solo adelanta el reloj (no espera de verdad) y suma cuánto se "durmió".
const relojFalso = () => {
    const r = { t: 1_000_000, dormido: 0 };
    r.reloj = () => r.t;
    // setImmediate primero: deja correr lo que ya iba a salir antes de "adelantar" el reloj
    r.dormir = async (ms) => { await new Promise((ok) => setImmediate(ok)); r.t += ms; r.dormido += ms; };
    return r;
};
const respuesta = (status, body = {}, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('429 → espera lo que pide Retry-After y reintenta (GET)', async () => {
    const r = relojFalso();
    const urls = [];
    const fetchFn = async (url) => { urls.push(url); return urls.length === 1 ? respuesta(429, { message: 'too many requests.' }, { 'Retry-After': '3' }) : respuesta(200, { ok: 1 }); };
    const l = crearLimitador({ fetchFn, reloj: r.reloj, dormir: r.dormir, cacheMs: 0 });
    const res = await l.pedir('https://data/x');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: 1 });
    assert.equal(urls.length, 2);
    assert.ok(r.dormido >= 3000, `durmió ${r.dormido} ms`);
});

test('429 en todos los intentos → regresa el 429 después de 4 reintentos (5 salidas)', async () => {
    const r = relojFalso();
    let n = 0;
    const l = crearLimitador({ fetchFn: async () => { n += 1; return respuesta(429); }, reloj: r.reloj, dormir: r.dormir, cacheMs: 0 });
    const res = await l.pedir('https://data/x');
    assert.equal(res.status, 429);
    assert.equal(n, 5);
});

test('una orden (POST) con 429 NO se reintenta: nunca se manda dos veces', async () => {
    const r = relojFalso();
    let n = 0;
    const l = crearLimitador({ fetchFn: async () => { n += 1; return respuesta(429); }, reloj: r.reloj, dormir: r.dormir });
    const res = await l.pedir('https://trading/v2/orders', { method: 'POST', body: '{}' }, { cubeta: 'trading', guardar: true });
    assert.equal(res.status, 429);
    assert.equal(n, 1);
});

test('la misma URL pedida 3 veces a la vez → sale UNA petición y las 3 reciben la respuesta', async () => {
    const r = relojFalso();
    let n = 0;
    const fetchFn = async () => { n += 1; await Promise.resolve(); return respuesta(200, { snapshots: { A: 1 } }); };
    const l = crearLimitador({ fetchFn, reloj: r.reloj, dormir: r.dormir });
    const rs = await Promise.all([1, 2, 3].map(() => l.pedir('https://data/cadena?v=1', {}, { guardar: true })));
    assert.equal(n, 1);
    for (const res of rs) assert.deepEqual(await res.json(), { snapshots: { A: 1 } });
});

test('respuesta guardada: se reutiliza dentro de cacheMs y se vuelve a pedir después', async () => {
    const r = relojFalso();
    let n = 0;
    const l = crearLimitador({ fetchFn: async () => { n += 1; return respuesta(200, { n }); }, reloj: r.reloj, dormir: r.dormir, cacheMs: 20000 });
    assert.deepEqual(await (await l.pedir('https://data/y', {}, { guardar: true })).json(), { n: 1 });
    r.t += 10000;
    assert.deepEqual(await (await l.pedir('https://data/y', {}, { guardar: true })).json(), { n: 1 });
    r.t += 15000;
    assert.deepEqual(await (await l.pedir('https://data/y', {}, { guardar: true })).json(), { n: 2 });
    assert.equal(n, 2);
});

test('un error (502) no se guarda: la siguiente vez se vuelve a pedir', async () => {
    const r = relojFalso();
    let n = 0;
    const l = crearLimitador({ fetchFn: async () => { n += 1; return respuesta(n === 1 ? 502 : 200, {}); }, reloj: r.reloj, dormir: r.dormir });
    assert.equal((await l.pedir('https://data/z', {}, { guardar: true })).status, 502);
    assert.equal((await l.pedir('https://data/z', {}, { guardar: true })).status, 200);
    assert.equal(n, 2);
});

test('cuenta y órdenes (guardar = false) siempre se piden frescas', async () => {
    const r = relojFalso();
    let n = 0;
    const l = crearLimitador({ fetchFn: async () => { n += 1; return respuesta(200, {}); }, reloj: r.reloj, dormir: r.dormir });
    await l.pedir('https://trading/v2/account', {}, { cubeta: 'trading' });
    await l.pedir('https://trading/v2/account', {}, { cubeta: 'trading' });
    assert.equal(n, 2);
});

test('límite por minuto: con 3 por minuto, la 4a petición espera a que la 1a cumpla 60 s', async () => {
    const r = relojFalso();
    const horas = [];
    const l = crearLimitador({ fetchFn: async () => { horas.push(r.t); return respuesta(200); }, reloj: r.reloj, dormir: r.dormir, porMinuto: 3, cacheMs: 0 });
    await Promise.all([1, 2, 3, 4].map((i) => l.pedir(`https://data/${i}`)));
    assert.equal(horas.length, 4);
    assert.equal(horas[2] - horas[0], 0, 'las 3 primeras salen juntas');
    assert.ok(horas[3] - horas[0] >= 60000 && horas[3] - horas[0] <= 60100, `la 4a salió a los ${horas[3] - horas[0]} ms`);
    // en cualquier ventana de 60 s nunca salen más de 3
    for (let i = 3; i < horas.length; i += 1) assert.ok(horas[i] - horas[i - 3] >= 60000);
});

test('máximo de peticiones simultáneas: nunca más de 2 en camino', async () => {
    let enCamino = 0;
    let maximo = 0;
    const fetchFn = async () => {
        enCamino += 1; maximo = Math.max(maximo, enCamino);
        await new Promise((res) => setTimeout(res, 5));
        enCamino -= 1;
        return respuesta(200);
    };
    const l = crearLimitador({ fetchFn, simultaneas: 2, cacheMs: 0 });
    await Promise.all(Array.from({ length: 7 }, (_, i) => l.pedir(`https://data/${i}`)));
    assert.equal(maximo, 2);
});

test('si fetch falla (sin red / tiempo agotado) el error llega al llamador y la fila sigue funcionando', async () => {
    let n = 0;
    const fetchFn = async () => { n += 1; if (n === 1) { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; } return respuesta(200); };
    const l = crearLimitador({ fetchFn, simultaneas: 1, cacheMs: 0 });
    await assert.rejects(l.pedir('https://data/a'), (e) => e.name === 'TimeoutError');
    assert.equal((await l.pedir('https://data/b')).status, 200);
    assert.equal(l.estado().cubetas.datos.en_curso, 0);
});

test('esperaDe429: Retry-After, X-RateLimit-Reset o espera exponencial', () => {
    const h = (o) => new Headers(o);
    assert.equal(esperaDe429(h({ 'Retry-After': '5' }), 0), 5000);
    assert.equal(esperaDe429(h({ 'X-RateLimit-Reset': '1010' }), 0, 1_000_000), 10250);
    assert.equal(esperaDe429(h({}), 0), 1000);
    assert.equal(esperaDe429(h({}), 2), 4000);
    assert.equal(esperaDe429(h({}), 9), 8000);
    assert.equal(esperaDe429(h({ 'Retry-After': '999' }), 0), 60000);
});
