// Pruebas de los SERVICIOS del motor F0: POST /quant/valuar y POST /quant/iv (valuar.service.js e iv.service.js).
// Las fórmulas ya se prueban en quant.test.js; aquí se revisa lo que hay alrededor: validaciones, lo que se guarda en
// MongoDB y el resumen en Supabase (resultados_valuacion). MongoDB y Supabase son stubs. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Valuacion from '../src/api/v2/models/Valuacion.js';
import ResultadoIV from '../src/api/v2/models/Iv.js';
import resultadosService from '../src/api/v2/services/resultadosValuacion.service.js';
import { valuar } from '../src/api/v2/services/valuar.service.js';
import { calcularIV } from '../src/api/v2/services/iv.service.js';
import { precioBS } from '../src/api/v2/quant/valuar.js';

let enMongo;
let enSupabase;
beforeEach(() => {
    enMongo = [];
    enSupabase = [];
    Valuacion.create = async (doc) => { enMongo.push(doc); return { toObject: () => ({ _id: 'v1', ...doc }) }; };
    ResultadoIV.create = async (doc) => { enMongo.push(doc); return doc; };
    resultadosService.crearVarios = async (filas) => { enSupabase.push(...filas); return filas.map((f, i) => ({ id: `r${i}`, modelo: f.modelo })); };
});

const call = { tipo: 'CALL', precio_subyacente: 100, strike: 100, T: 1, tasa_libre_riesgo: 0.05, volatilidad: 0.2 };

// ---------- /quant/valuar ----------

test('valuar: call de referencia (S=K=100, T=1, r=5%, σ=20%) → Black-Scholes 10.4506 y binomial a menos de 1 centavo', async () => {
    const r = await valuar(call);
    assert.equal(Number(r.resultados.precio_black_scholes.toFixed(4)), 10.4506);
    assert.ok(Math.abs(r.resultados.diferencia) < 0.01);
    assert.equal(Number(r.resultados.delta.toFixed(4)), 0.6368);
    assert.equal(enMongo.length, 1, 'se guarda en MongoDB');
});

test('valuar con ticker: también guarda 2 filas en Supabase (BLACK_SCHOLES y BINOMIAL)', async () => {
    const r = await valuar({ ...call, ticker: 'AAPL' });
    assert.equal(r.resultados_valuacion.guardado, true);
    assert.deepEqual(enSupabase.map((f) => f.modelo), ['BLACK_SCHOLES', 'BINOMIAL']);
    assert.equal(enSupabase[0].ticker, 'AAPL');
});

test('valuar sin ticker: no guarda en Supabase y lo dice; si Supabase falla, la valuación igual se regresa', async () => {
    const sin = await valuar(call);
    assert.equal(sin.resultados_valuacion.guardado, false);
    assert.match(sin.resultados_valuacion.motivo, /falta el ticker/);
    resultadosService.crearVarios = async () => { throw new Error('Supabase caído'); };
    const conFalla = await valuar({ ...call, ticker: 'AAPL' });
    assert.equal(conFalla.resultados_valuacion.guardado, false);
    assert.match(conFalla.resultados_valuacion.motivo, /Supabase caído/);
    assert.ok(conFalla.resultados.precio_black_scholes > 0);
});

test('valuar: entradas inválidas → 400 (tipo, precio, pasos, vencimiento, volatilidad)', async () => {
    for (const malo of [{ tipo: 'X' }, { precio_subyacente: 0 }, { pasos: 5 }, { T: undefined, fecha_vencimiento: '2020-01-01' }, { volatilidad: 0 }]) {
        await assert.rejects(valuar({ ...call, ...malo }), (e) => e.output.statusCode === 400, JSON.stringify(malo));
    }
    assert.equal(enMongo.length, 0, 'no se guarda nada si los datos están mal');
});

test('valuar: error de validación de MongoDB → 400; cualquier otro error de la base → 500', async () => {
    Valuacion.create = async () => { const e = new Error('ticker muy largo'); e.name = 'ValidationError'; throw e; };
    await assert.rejects(valuar(call), (e) => e.output.statusCode === 400);
    Valuacion.create = async () => { throw new Error('sin conexión'); };
    await assert.rejects(valuar(call), (e) => e.output.statusCode === 500);
});

// ---------- /quant/iv ----------

test('iv: recupera la volatilidad con la que se calculó el precio (σ = 0.20) y la compara con el binomial', async () => {
    const precio = precioBS('CALL', 100, 100, 1, 0.05, 0.2, 0);
    const r = await calcularIV({ ...call, precio_mercado: precio });
    assert.equal(Number(r.newton_raphson.iv.toFixed(4)), 0.2);
    assert.equal(r.newton_raphson.convergio, true);
    assert.ok(Math.abs(r.comparacion_binomial.diferencia_iv) < 0.005);
    assert.equal(enMongo.length, 1, 'se guarda en resultados_iv');
});

test('iv: precio fuera de los límites sin arbitraje → 400; precio_mercado faltante → 400', async () => {
    await assert.rejects(calcularIV({ ...call, precio_mercado: 150 }), (e) => e.output.statusCode === 400 && /fuera de límites/.test(e.message));
    await assert.rejects(calcularIV({ ...call }), (e) => e.output.statusCode === 400);
});

test('iv: si MongoDB falla al guardar → 500', async () => {
    ResultadoIV.create = async () => { throw new Error('sin conexión'); };
    await assert.rejects(calcularIV({ ...call, precio_mercado: 10.45 }), (e) => e.output.statusCode === 500);
});
