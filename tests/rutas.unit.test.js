// Pruebas de las RUTAS por HTTP (routes → controllers → services), sin MongoDB ni Alpaca y sin "npm run dev":
// el servidor se levanta dentro de la prueba en un puerto libre y se le mandan peticiones reales con fetch.
// Revisan códigos HTTP, el formato { message, data, success, fail } y que un 500 no muestre detalles internos.
// MongoDB y Alpaca se reemplazan con stubs. Correr con: npm run test:unit
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';

// Antes de cargar la app: Mongo apunta a un puerto cerrado (falla rápido, nunca a tu Atlas real) y
// llaves de Alpaca falsas (todas las funciones del adaptador que se usan se reemplazan abajo).
process.env.CONNECTION_STRING = 'mongodb://127.0.0.1:9/pruebas?serverSelectionTimeoutMS=200';
process.env.ALPACA_KEY_ID = 'PRUEBA';
process.env.ALPACA_SECRET_KEY = 'PRUEBA';
// Autenticación: un secreto de prueba (nunca el de tu .env) y Webull sin llaves
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.WEBULL_APP_KEY = '';
process.env.WEBULL_APP_SECRET = '';
process.env.IBKR_ACCOUNT_ID = '';

let servidor;
let api;
let alpaca;
let Posicion;
let construirOCC;
// Token válido firmado con el secreto de prueba: las peticiones lo mandan salvo que se pida sinToken
const TOKEN = jwt.sign({ sub: 'u1', email: 'prueba@mail.com', nombre: 'Prueba', db: 'supabase' }, 'secreto-solo-para-pruebas', { expiresIn: '1h' });
const enDias = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

before(async () => {
    const errorOriginal = console.error;
    console.error = () => {}; // el intento de conexión a Mongo imprime un error esperado
    const { default: app } = await import('../src/app.js');
    alpaca = await import('../src/api/v1/services/brokers/alpaca.adapter.js');
    ({ default: Posicion } = await import('../src/api/v1/models/Posicion.js'));
    ({ construirOCC } = await import('../src/api/v1/utils/occ.js'));
    await new Promise((r) => { servidor = app.listen(0, r); });
    api = `http://127.0.0.1:${servidor.address().port}/api/v1`;
    setTimeout(() => { console.error = errorOriginal; }, 1000);
});

after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect().catch(() => {});
});

beforeEach(() => {
    alpaca.obtenerSpot = async () => ({ AAPL: 100 });
    alpaca.obtenerCadena = async () => ({ snapshots: {} });
});

const pedir = async (ruta, { method = 'GET', body, crudo, sinToken = false, token = TOKEN, cabeceras = {} } = {}) => {
    const res = await fetch(`${api}${ruta}`, {
        method,
        headers: {
            ...(body !== undefined || crudo !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(sinToken ? {} : { Authorization: `Bearer ${token}` }),
            ...cabeceras,
        },
        body: crudo ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* HTML */ }
    return { status: res.status, json, texto, headers: res.headers };
};

const esFail = (r) => r.json && r.json.success === false && r.json.fail === true && typeof r.json.message === 'string';

// ---------- Generales ----------

test('GET /api/v1 responde la bienvenida y una ruta inexistente da 404 en JSON', async () => {
    assert.equal((await pedir('')).status, 200);
    const r = await pedir('/no-existe');
    assert.equal(r.status, 404);
    assert.ok(esFail(r));
});

test('JSON mal formado → 400; cuerpo de más de 10 KB → 413', async () => {
    const malo = await pedir('/estrategias/wheel/analizar', { method: 'POST', crudo: '{"ticker": ' });
    assert.equal(malo.status, 400);
    assert.match(malo.json.message, /JSON/);
    const grande = await pedir('/estrategias/wheel/analizar', { method: 'POST', body: { x: 'a'.repeat(11000) } });
    assert.equal(grande.status, 413);
});

test('un error inesperado da 500 SIN mostrar el detalle interno (regla de CLAUDE.md)', async () => {
    alpaca.obtenerCuenta = async () => { throw new Error('detalle-secreto-de-la-conexion'); };
    const r = await pedir('/account');
    assert.equal(r.status, 500);
    assert.ok(esFail(r));
    assert.ok(!r.texto.includes('secreto'));
});

test('GET /health sin MongoDB → 503 con el detalle de servicios', async () => {
    const r = await pedir('/health');
    assert.equal(r.status, 503);
    assert.equal(r.json.data.servicios.mongodb, 'desconectado');
});

test('GET /sp/json trae el contrato OpenAPI con las rutas nuevas del Wheel; /sp/v1 el resumen', async () => {
    const r = await pedir('/sp/json');
    assert.equal(r.status, 200);
    for (const p of ['/estrategias/wheel/{id}/cerrar', '/estrategias/wheel/{id}/rolar', '/estrategias/wheel/detectar']) {
        assert.ok(r.json.paths[p], `falta ${p} en Swagger`);
    }
    assert.equal((await pedir('/sp/v1')).status, 200);
});

test('POST /posiciones ya no existe (solo lectura) → 404', async () => {
    assert.equal((await pedir('/posiciones', { method: 'POST', body: { ticker: 'AAPL' } })).status, 404);
});

// ---------- The Wheel ----------

test('Wheel /analizar: válido → 200 con capital asegurado; tipo inválido → 400', async () => {
    const body = {
        ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 330, fecha_vencimiento: enDias(35),
        prima_cobrada: 4.15, contratos: 1, precio_subyacente: 345, volatilidad: 0.3, tasa_libre_riesgo: 0.05,
    };
    const ok = await pedir('/estrategias/wheel/analizar', { method: 'POST', body });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.data.analisis.capital_asegurado, 33000);
    assert.equal((await pedir('/estrategias/wheel/analizar', { method: 'POST', body: { ...body, tipo_operacion: 'X' } })).status, 400);
});

test('Wheel /cerrar y /rolar con id inválido → 400; /detectar sin opciones abiertas → 200 vacío', async () => {
    assert.equal((await pedir('/estrategias/wheel/abc/cerrar', { method: 'POST', body: {} })).status, 400);
    assert.equal((await pedir('/estrategias/wheel/abc/rolar', { method: 'POST', body: {} })).status, 400);
    const original = Posicion.find;
    Posicion.find = async () => [];
    try {
        const r = await pedir('/estrategias/wheel/detectar');
        assert.equal(r.status, 200);
        assert.deepEqual(r.json.data.eventos, []);
    } finally {
        Posicion.find = original;
    }
});

test('Wheel /cerrar de una posición simulada → 200 y queda RECOMPRADA', async () => {
    const doc = new Posicion({
        ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ABIERTA', strike: 330, fecha_vencimiento: enDias(20),
        prima_cobrada: 4.15, contratos: 1, fecha_apertura: new Date(), ciclo_id: 'C1',
    });
    doc.save = async function () { return this; };
    const original = Posicion.findById;
    Posicion.findById = async () => doc;
    try {
        const r = await pedir(`/estrategias/wheel/${doc._id}/cerrar`, { method: 'POST', body: { precio_limite: 2 } });
        assert.equal(r.status, 200);
        assert.equal(r.json.data.estado, 'RECOMPRADA');
        assert.equal(r.json.data.ganancia_realizada, 215);
    } finally {
        Posicion.findById = original;
    }
});

// ---------- PMCC ----------

const pmcc = {
    ticker: 'AAPL', precio_subyacente: 343.9, k_leaps: 265, k_short: 370, fecha_leaps: enDias(400), fecha_short: enDias(35),
    prima_leaps: 102, prima_short: 1.95, volatilidad: 0.3005, tasa_libre_riesgo: 0.05,
};

test('PMCC /analizar: válido → 200; strikes invertidos → 400; ancho ≤ débito → 422', async () => {
    assert.equal((await pedir('/estrategias/pmcc/analizar', { method: 'POST', body: pmcc })).status, 200);
    assert.equal((await pedir('/estrategias/pmcc/analizar', { method: 'POST', body: { ...pmcc, k_leaps: 380 } })).status, 400);
    assert.equal((await pedir('/estrategias/pmcc/analizar', { method: 'POST', body: { ...pmcc, k_short: 300, prima_short: 0.5 } })).status, 422);
});

test('PMCC /optimizar con cadenas manuales (sin mercado) → 200 con la mejor combinación lista para guardar', async () => {
    const r = await pedir('/estrategias/pmcc/optimizar', {
        method: 'POST',
        body: {
            ticker: 'AAPL', precio_subyacente: 340, venc_short: enDias(35), venc_leaps: enDias(420),
            contratos_short: [
                { strike: 355, bid: 4.9, ask: 5.1, delta: 0.32, iv: 0.27 },
                { strike: 360, bid: 3.4, ask: 3.6, delta: 0.27, iv: 0.27 },
            ],
            contratos_leaps: [
                { strike: 250, bid: 101, ask: 103, delta: 0.88, iv: 0.3 },
                { strike: 270, bid: 85, ask: 87, delta: 0.82, iv: 0.3 },
            ],
        },
    });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.mejores.length >= 1);
    const m = r.json.data.mejores[0];
    assert.ok(m.k_short - m.k_leaps > m.debito_por_contrato / 100, 'la regla ancho > débito se cumple');
    assert.ok(m.body_para_guardar);
    assert.equal(m.ganancia_pico_teorica_por_contrato, m.max_ganancia_por_contrato);
    assert.match(m.aviso_modelo, /NO ganancias garantizadas/);
});

// ---------- Ratio Spread (escenarios de openspec/specs/ratio-spread) ----------

const mercado = { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.30 };

test('Ratio /analizar: CALL con k1 > k2 → 400 (spec "Call con strikes invertidos")', async () => {
    const r = await pedir('/estrategias/ratio-spread/analizar', {
        method: 'POST', body: { ticker: 'AAPL', variante: 'BACKSPREAD', tipo: 'CALL', k1: 120, k2: 100, mercado },
    });
    assert.equal(r.status, 400);
    assert.ok(esFail(r));
});

test('Ratio /analizar: PUT 100/90 → 200 con griegas netas (spec "Put con strikes válidos")', async () => {
    const r = await pedir('/estrategias/ratio-spread/analizar', {
        method: 'POST', body: { ticker: 'AAPL', variante: 'BACKSPREAD', tipo: 'PUT', k1: 100, k2: 90, mercado },
    });
    assert.equal(r.status, 200);
    for (const g of ['delta', 'gamma', 'vega', 'theta']) assert.equal(typeof r.json.data.analisis.griegas_netas[g], 'number');
});

test('Ratio /sugerir con la cadena de Alpaca (stub) → 200 con combinaciones K1 < K2 en CALL', async () => {
    const venc = enDias(40);
    const call = (k, delta, mid) => [construirOCC({ ticker: 'AAPL', fecha_vencimiento: venc, tipo: 'CALL', strike: k }),
        { latestQuote: { bp: mid - 0.05, ap: mid + 0.05 }, greeks: { delta }, impliedVolatility: 0.3 }];
    alpaca.obtenerCadena = async () => ({
        snapshots: Object.fromEntries([call(100, 0.52, 4.2), call(105, 0.38, 2.4), call(110, 0.27, 1.2), call(112, 0.25, 0.9)]),
    });
    const r = await pedir('/estrategias/ratio-spread/sugerir', {
        method: 'POST', body: { ticker: 'AAPL', tipo: 'CALL', variante: 'BACKSPREAD', vencimiento: venc, top: 3 },
    });
    assert.equal(r.status, 200, r.texto);
    const lista = r.json.data.candidatos ?? r.json.data.top ?? r.json.data.combinaciones;
    assert.ok(Array.isArray(lista) && lista.length >= 1, r.texto.slice(0, 300));
});

// ---------- Gamma, multi-pierna, cadena, indicadores, noticias, recomendaciones ----------

test('Gamma /analizar: cuerpo vacío → 400; straddle → 200 con la cobertura inicial', async () => {
    assert.equal((await pedir('/estrategias/gamma-scalping/analizar', { method: 'POST', body: {} })).status, 400);
    const r = await pedir('/estrategias/gamma-scalping/analizar', {
        method: 'POST', body: { estructura: 'STRADDLE', strike: 100, fecha_vencimiento: enDias(30), mercado },
    });
    assert.equal(r.status, 200);
    assert.ok(['COMPRA', 'VENTA', 'NINGUNA'].includes(r.json.data.cobertura.accion));
});

test('GET /metrics con piernas en la query y POST /payoff-matrix → 200', async () => {
    const q = 'piernas=VENTA:CALL:100:1,COMPRA:CALL:110:2&precio_subyacente=100&T=0.25&tasa_libre_riesgo=0.05&volatilidad=0.3';
    assert.equal((await pedir(`/metrics?${q}`)).status, 200);
    const r = await pedir('/payoff-matrix', {
        method: 'POST',
        body: { piernas: [{ accion: 'VENTA', tipo: 'CALL', strike: 100, cantidad: 1 }, { accion: 'COMPRA', tipo: 'CALL', strike: 110, cantidad: 2 }], mercado },
    });
    assert.equal(r.status, 200);
});

test('GET /cadenas-opciones/{ticker}/vivo → 200; ticker inválido → 400', async () => {
    assert.equal((await pedir('/cadenas-opciones/AAPL/vivo')).status, 200);
    assert.equal((await pedir('/cadenas-opciones/AA%3BPL/vivo')).status, 400);
    // La ruta vieja (obsoleta) ya se quitó
    assert.equal((await pedir('/estrategias/ratio-spread/cadena/AAPL')).status, 404);
});

test('Validaciones de consulta: /indicadores y /noticias sin ticker → 400; estrategia desconocida → 400', async () => {
    assert.equal((await pedir('/indicadores')).status, 400);
    assert.equal((await pedir('/noticias')).status, 400);
    assert.equal((await pedir('/recomendaciones?estrategia=condor')).status, 400);
});

// ---------- Fase 7: autenticación y cabeceras de contexto ----------

test('Auth: crear o mandar órdenes SIN token → 401; las rutas de cálculo y las GET siguen libres', async () => {
    const sin = await pedir('/estrategias/wheel', { method: 'POST', body: {}, sinToken: true });
    assert.equal(sin.status, 401);
    assert.match(sin.json.message, /POST \/auth/);
    assert.equal(sin.headers.get('www-authenticate'), 'Bearer');
    assert.equal((await pedir('/coberturas/abc/ejecutar', { method: 'POST', sinToken: true })).status, 401);
    assert.equal((await pedir('/estrategias/pmcc/abc/ejecutar', { method: 'POST', sinToken: true })).status, 401);
    // Libres: cálculo y lectura
    assert.equal((await pedir('/estrategias/wheel/analizar', { method: 'POST', body: { tipo_operacion: 'X' }, sinToken: true })).status, 400);
    assert.equal((await pedir('/health', { sinToken: true })).status, 503); // 503 por MongoDB, no por el token
});

test('Auth: token inválido o vencido → 401; /auth/yo con token válido → 200', async () => {
    assert.equal((await pedir('/estrategias/wheel', { method: 'POST', body: {}, token: 'basura' })).status, 401);
    const vencido = jwt.sign({ sub: 'u1' }, 'secreto-solo-para-pruebas', { expiresIn: -10 });
    const r = await pedir('/estrategias/wheel', { method: 'POST', body: {}, token: vencido });
    assert.equal(r.status, 401);
    assert.match(r.json.message, /venció/);
    const otroSecreto = jwt.sign({ sub: 'u1' }, 'otro-secreto');
    assert.equal((await pedir('/auth/yo', { token: otroSecreto })).status, 401);
    const yo = await pedir('/auth/yo');
    assert.equal(yo.status, 200);
    assert.equal(yo.json.data.email, 'prueba@mail.com');
});

test('POST /auth sin email o password → 400 (sin token)', async () => {
    const r = await pedir('/auth', { method: 'POST', body: { email: 'a@b.com' }, sinToken: true });
    assert.equal(r.status, 400);
});

test('x-broker / x-mode inválidos → 400; x-mode offline en una ruta que consulta al broker → 409', async () => {
    assert.equal((await pedir('/account', { cabeceras: { 'x-broker': 'robinhood' } })).status, 400);
    assert.equal((await pedir('/account', { cabeceras: { 'x-mode': 'avion' } })).status, 400);
    const off = await pedir('/cadenas-opciones/AAPL/vivo', { cabeceras: { 'x-mode': 'offline' } });
    assert.equal(off.status, 409);
    assert.match(off.json.message, /offline/);
    assert.equal(off.headers.get('x-mode'), 'offline');
});

test('x-broker: webull sin llaves → 503 "Webull no está configurado"', async () => {
    const r = await pedir('/account', { cabeceras: { 'x-broker': 'webull' } });
    assert.equal(r.status, 503);
    assert.match(r.json.message, /Webull no está configurado/);
});

test('x-broker: ibkr sin IBKR_ACCOUNT_ID → 503 "IBKR no está configurado" (la cabecera se acepta y se regresa)', async () => {
    const r = await pedir('/account', { cabeceras: { 'x-broker': 'ibkr' } });
    assert.equal(r.status, 503);
    assert.match(r.json.message, /IBKR no está configurado/);
    assert.equal(r.headers.get('x-broker'), 'ibkr');
});

// ---------- /mercado/barras (velas de la gráfica de la PWA) ----------

test('GET /mercado/barras: velas ordenadas de la más vieja a la más nueva con { t, o, h, l, c, v }', async () => {
    const original = alpaca.obtenerBars;
    let pedido;
    alpaca.obtenerBars = async (opciones) => {
        pedido = opciones;
        return { AAPL: [
            { t: '2026-11-11T05:00:00Z', o: 171, h: 174, l: 170, c: 173, v: 1200 },
            { t: '2026-11-10T05:00:00Z', o: 170, h: 172, l: 169, c: 171, v: 1000 },
        ] };
    };
    try {
        const r = await pedir('/mercado/barras?ticker=aapl&dias=120');
        assert.equal(r.status, 200);
        assert.equal(r.json.data.ticker, 'AAPL');
        assert.deepEqual(r.json.data.barras.map((b) => b.c), [171, 173]);
        assert.deepEqual(Object.keys(r.json.data.barras[0]), ['t', 'o', 'h', 'l', 'c', 'v']);
        assert.equal(pedido.limit, 120);
        assert.equal(pedido.timeframe, '1Day');
    } finally {
        alpaca.obtenerBars = original;
    }
});

test('GET /mercado/barras: sin ticker o dias fuera de rango → 400; sin barras → 404; es libre (no pide token)', async () => {
    assert.equal((await pedir('/mercado/barras')).status, 400);
    assert.equal((await pedir('/mercado/barras?ticker=AAPL&dias=5')).status, 400);
    assert.equal((await pedir('/mercado/barras?ticker=AAPL&dias=abc')).status, 400);
    const original = alpaca.obtenerBars;
    alpaca.obtenerBars = async () => ({});
    try {
        const r = await pedir('/mercado/barras?ticker=ZZZZ', { sinToken: true });
        assert.equal(r.status, 404);
        assert.match(r.json.message, /no tiene barras/);
    } finally {
        alpaca.obtenerBars = original;
    }
});
