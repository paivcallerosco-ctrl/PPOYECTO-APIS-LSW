// Pruebas de INTEGRACIÓN de Ratio Spread, Gamma Scalping, Coberturas y autenticación por HTTP contra el servidor real.
// Lo que guardan en MongoDB lo borran al final. Ninguna manda órdenes a Alpaca.
// Requisito: "npm run dev" corriendo y JWT_SECRET en el .env. Correr con: npm run test:integracion
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pedir, listoParaGuardar, enDias } from './ayuda.js';

const porBorrar = [];
after(async () => {
    for (const ruta of porBorrar.reverse()) await pedir(ruta, { method: 'DELETE' });
});

const mercado = { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.3 };

// ---------- Ratio Spread ----------

test('Ratio /analizar: CALL con k1 > k2 → 400; backspread 100/110 → 200 con crédito 0.8943 (sin token)', async () => {
    assert.equal((await pedir('/estrategias/ratio-spread/analizar', { method: 'POST', sinToken: true, body: { variante: 'BACKSPREAD', tipo: 'CALL', k1: 120, k2: 100, mercado } })).status, 400);
    const r = await pedir('/estrategias/ratio-spread/analizar', {
        method: 'POST', sinToken: true, body: { variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 1, largo: 2 }, mercado },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.analisis.credito_neto, 0.8943);
});

test('Ratio CRUD: crear (BORRADOR) → consultar → editar recalcula → agregar y quitar pata → borrar', async (t) => {
    if (!(await listoParaGuardar(t))) return;
    const rs = '/estrategias/ratio-spread';
    const c = await pedir(rs, { method: 'POST', body: { ticker: 'AAPL', variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110, mercado } });
    assert.equal(c.status, 201, c.texto);
    const id = c.json.data._id;
    porBorrar.push(`${rs}/${id}`);
    assert.equal(c.json.data.estado, 'BORRADOR');

    assert.equal((await pedir(`${rs}/${id}`)).status, 200);
    const editada = await pedir(`${rs}/${id}`, { method: 'PUT', body: { mercado: { volatilidad: 0.35 } } });
    assert.equal(editada.status, 200, editada.texto);
    assert.notEqual(editada.json.data.analisis.credito_neto, c.json.data.analisis.credito_neto, 'el análisis se recalcula');

    const pata = await pedir(`${rs}/${id}/piernas`, { method: 'POST', body: { accion: 'COMPRA', tipo: 'CALL', strike: 120, cantidad: 1 } });
    assert.equal(pata.status, 201, pata.texto);
    assert.equal((await pedir(`${rs}/${id}/piernas/${pata.json.data.pierna._id}`, { method: 'DELETE' })).status, 200);
    // Pata PUT en una posición CALL → 400
    assert.equal((await pedir(`${rs}/${id}/piernas`, { method: 'POST', body: { accion: 'COMPRA', tipo: 'PUT', strike: 90, cantidad: 1 } })).status, 400);

    assert.equal((await pedir(`${rs}/${id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await pedir(`${rs}/${id}`)).status, 404);
    porBorrar.pop();
});

// ---------- Gamma Scalping ----------

test('Gamma: analizar vacío → 400; guardar ABIERTA → seguimiento → ajuste manual → borrar con confirmar', async (t) => {
    assert.equal((await pedir('/estrategias/gamma-scalping/analizar', { method: 'POST', body: {}, sinToken: true })).status, 400);
    if (!(await listoParaGuardar(t))) return;
    const g = '/estrategias/gamma-scalping';
    const c = await pedir(g, {
        method: 'POST',
        body: { ticker: 'AAPL', estructura: 'STRADDLE', strike: 100, fecha_vencimiento: enDias(30), cantidad_contratos: 1, abrir: true, mercado: { precio_subyacente: 100, tasa_libre_riesgo: 0.05, volatilidad: 0.3 } },
    });
    assert.equal(c.status, 201, c.texto);
    const id = c.json.data._id;
    porBorrar.push(`${g}/${id}?confirmar=true`);
    assert.equal(c.json.data.estado, 'ABIERTA');

    // Con precio_subyacente no consulta a Alpaca
    const s = await pedir(`${g}/${id}/seguimiento?precio_subyacente=106`);
    assert.equal(s.status, 200, s.texto);

    const a = await pedir(`${g}/${id}/ajustar`, { method: 'POST', body: { precio_subyacente: 106, accion: 'VENTA', cantidad_acciones: 20 } });
    assert.equal(a.status, 200, a.texto);
    assert.equal(a.json.data.ajuste.accion, 'VENTA');

    // ABIERTA con ajustes: sin confirmar → 409; con confirmar → 200
    assert.equal((await pedir(`${g}/${id}`, { method: 'DELETE' })).status, 409);
    assert.equal((await pedir(`${g}/${id}?confirmar=true`, { method: 'DELETE' })).status, 200);
    porBorrar.pop();
});

// ---------- Coberturas (solo validaciones: el análisis pide la cadena de Alpaca) ----------

test('Coberturas: 150 acciones → 400; collar con call abajo del put → 400 (sin token, no llega a Alpaca)', async () => {
    const pp = await pedir('/protective-put/analizar', { method: 'POST', sinToken: true, body: { ticker: 'AAPL', cantidad_acciones: 150, vencimiento: enDias(30), strike_put: 320 } });
    assert.equal(pp.status, 400);
    assert.match(pp.json.message, /múltiplo de 100/);
    const col = await pedir('/collar-spread/analizar', { method: 'POST', sinToken: true, body: { ticker: 'AAPL', cantidad_acciones: 100, vencimiento: enDias(30), strike_put: 320, strike_call: 300 } });
    assert.equal(col.status, 400);
    // Guardar sí pide token
    assert.equal((await pedir('/protective-put', { method: 'POST', sinToken: true, body: {} })).status, 401);
});

// ---------- Autenticación y cabeceras ----------

test('Auth: /auth/yo con el token de prueba → 200; sin token → 401; x-mode offline en la cadena → 409', async (t) => {
    if (!(await listoParaGuardar(t))) return;
    const yo = await pedir('/auth/yo');
    assert.equal(yo.status, 200);
    assert.equal(yo.json.data.email, 'pruebas@integracion');
    assert.equal((await pedir('/auth/yo', { sinToken: true })).status, 401);
    assert.equal((await pedir('/cadenas-opciones/AAPL/vivo', { cabeceras: { 'x-mode': 'offline' } })).status, 409);
    assert.equal((await pedir('/account', { cabeceras: { 'x-broker': 'nada' } })).status, 400);
});
