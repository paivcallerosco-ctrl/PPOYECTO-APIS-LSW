// Pruebas de las coberturas (coberturas.service.js): Protective Put y Collar.
// No usan MongoDB ni Alpaca: el modelo y el broker son stubs. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Cobertura from '../src/api/v2/models/Cobertura.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as cob from '../src/api/v2/services/coberturas.service.js';
import { construirOCC } from '../src/api/v2/utils/occ.js';

const enDias = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const VENC = enDias(30);
const occ = (tipo, k) => construirOCC({ ticker: 'AAPL', fecha_vencimiento: `${VENC}T00:00:00Z`, tipo, strike: k });
const PUT = occ('PUT', 320);
const CALL = occ('CALL', 370);

const cuerpo = (o = {}) => ({ ticker: 'aapl', cantidad_acciones: 100, vencimiento: VENC, strike_put: 320, precio_compra: 340, ...o });

let enviadas;
let candado;
let guardadas;
beforeEach(() => {
    enviadas = [];
    candado = false;
    guardadas = [];
    alpaca.obtenerSpot = async () => ({ AAPL: 345 });
    alpaca.obtenerCadena = async () => ({
        snapshots: {
            [PUT]: { latestQuote: { bp: 4.9, ap: 5.1 }, greeks: { delta: -0.22 }, impliedVolatility: 0.28 },
            [CALL]: { latestQuote: { bp: 2.9, ap: 3.1 }, greeks: { delta: 0.2 }, impliedVolatility: 0.26 },
        },
    });
    alpaca.obtenerPosiciones = async () => [{ symbol: 'AAPL', asset_class: 'us_equity', qty: '100', side: 'long' }];
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '100000' });
    alpaca.enviarOrden = async (orden) => {
        await new Promise((r) => setTimeout(r, 5));
        enviadas.push(orden);
        return { id: `orden-${enviadas.length}`, status: 'accepted' };
    };
    Cobertura.prototype.save = async function () { guardadas.push(this); return this; };
    Cobertura.findOneAndUpdate = async () => { if (candado) return null; candado = true; return {}; };
    Cobertura.updateOne = async () => { candado = false; return {}; };
});

// ---------- Validaciones ----------

test('cantidad_acciones que no es múltiplo de 100 → 400 (antes mandaba 1.5 contratos)', async () => {
    await assert.rejects(cob.analizar(cuerpo({ cantidad_acciones: 150 }), 'PROTECTIVE_PUT'), (e) => e.output.statusCode === 400 && /múltiplo de 100/.test(e.message));
    await assert.rejects(cob.analizar(cuerpo({ cantidad_acciones: 50 }), 'PROTECTIVE_PUT'), (e) => e.output.statusCode === 400);
});

test('collar con strike_call menor o igual al put → 400; vencimiento pasado → 400', async () => {
    await assert.rejects(cob.analizar(cuerpo({ strike_call: 300 }), 'COLLAR'), (e) => e.output.statusCode === 400);
    await assert.rejects(cob.analizar(cuerpo({ vencimiento: '2020-01-17' }), 'PROTECTIVE_PUT'), (e) => e.output.statusCode === 400);
});

test('contrato que no existe en la cadena → 404; sin bid/ask → 422 (antes tronaba con 500)', async () => {
    await assert.rejects(cob.analizar(cuerpo({ strike_put: 321 }), 'PROTECTIVE_PUT'), (e) => e.output.statusCode === 404);
    alpaca.obtenerCadena = async () => ({ snapshots: { [PUT]: { latestQuote: { bp: 0, ap: 0 } } } });
    await assert.rejects(cob.analizar(cuerpo(), 'PROTECTIVE_PUT'), (e) => e.output.statusCode === 422);
});

// ---------- Análisis ----------

test('protective put 320 a $5 sobre acciones compradas a 340: pierde máx $2,500 y no tiene tope de ganancia', async () => {
    const a = await cob.analizar(cuerpo(), 'PROTECTIVE_PUT');
    assert.equal(a.contratos, 1);
    assert.equal(a.analisis.costo_neto_por_accion, 5);
    assert.equal(a.analisis.costo_neto_total, 500);
    assert.equal(a.analisis.perdida_maxima, 2500);       // (340 − 320 + 5) × 100
    assert.equal(a.analisis.ganancia_maxima, null);
    assert.equal(a.analisis.breakeven, 345);
    assert.equal(enviadas.length, 0, 'analizar no manda nada');
});

test('collar 320/370: el put cuesta 5 y la call paga 3 → costo 2, pérdida máx 2,200 y ganancia máx 2,800', async () => {
    const a = await cob.analizar(cuerpo({ strike_call: 370 }), 'COLLAR');
    assert.equal(a.analisis.costo_neto_por_accion, 2);
    assert.equal(a.analisis.perdida_maxima, 2200);       // (340 − 320 + 2) × 100
    assert.equal(a.analisis.ganancia_maxima, 2800);      // (370 − 340 − 2) × 100
    assert.equal(a.analisis.techo, 370);
    assert.equal(a.piernas.length, 2);
});

test('crear guarda en BORRADOR y NO manda la orden', async () => {
    const r = await cob.crear(cuerpo(), 'PROTECTIVE_PUT');
    assert.equal(r.cobertura.estado, 'BORRADOR');
    assert.equal(guardadas.length, 1);
    assert.equal(enviadas.length, 0);
});

// ---------- Ejecutar ----------

const borrador = async (tipo = 'PROTECTIVE_PUT', o = {}) => {
    const { cobertura } = await cob.crear(cuerpo(o), tipo);
    Cobertura.findById = async () => cobertura;
    return cobertura;
};

test('ejecutar protective put: orden LÍMITE (no a mercado) de compra al MID con client_order_id', async () => {
    const doc = await borrador();
    const r = await cob.ejecutar(String(doc._id));
    assert.equal(enviadas.length, 1);
    const o = enviadas[0];
    assert.equal(o.type, 'limit');
    assert.equal(o.limit_price, '5.00');
    assert.equal(o.side, 'buy');
    assert.equal(o.position_intent, 'buy_to_open');
    assert.equal(o.qty, '1');
    assert.equal(o.client_order_id, `cobertura-${doc._id}-abrir`);
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(r.precio_limite, 5);
});

test('ejecutar collar: UNA orden mleg put comprado + call vendida con débito 2.00', async () => {
    const doc = await borrador('COLLAR', { strike_call: 370 });
    await cob.ejecutar(String(doc._id));
    const o = enviadas[0];
    assert.equal(o.order_class, 'mleg');
    assert.equal(o.limit_price, '2.00');
    assert.deepEqual(o.legs.map((l) => [l.symbol, l.side, l.position_intent]), [[PUT, 'buy', 'buy_to_open'], [CALL, 'sell', 'sell_to_open']]);
});

test('ejecutar dos veces al mismo tiempo: UNA orden y la otra petición recibe 409', async () => {
    const doc = await borrador();
    const r = await Promise.allSettled([cob.ejecutar(String(doc._id)), cob.ejecutar(String(doc._id))]);
    assert.equal(enviadas.length, 1);
    assert.equal(r.find((x) => x.status === 'rejected').reason.output.statusCode, 409);
    assert.equal(candado, false, 'el candado se libera');
});

test('ejecutar sin las acciones en Alpaca → 422 y no se manda nada', async () => {
    const doc = await borrador();
    alpaca.obtenerPosiciones = async () => [{ symbol: 'AAPL', asset_class: 'us_equity', qty: '50', side: 'long' }];
    await assert.rejects(cob.ejecutar(String(doc._id)), (e) => e.output.statusCode === 422 && /necesitas tenerlas/.test(e.message));
    assert.equal(enviadas.length, 0);
});

test('seguimiento: llena → ABIERTA con precio; cancelada sin llenar → CANCELADA', async () => {
    const doc = await borrador();
    await cob.ejecutar(String(doc._id));
    alpaca.consultarOrden = async () => ({ status: 'filled', filled_qty: '1', filled_avg_price: '4.95' });
    assert.equal((await cob.seguimiento(String(doc._id))).estado, 'ABIERTA');
    assert.equal(doc.broker.precio_ejecucion, 4.95);

    const otra = await borrador();
    await cob.ejecutar(String(otra._id));
    alpaca.consultarOrden = async () => ({ status: 'canceled', filled_qty: '0' });
    assert.equal((await cob.seguimiento(String(otra._id))).estado, 'CANCELADA');
});

test('eliminar: BORRADOR sí; ENVIADA → 409', async () => {
    const doc = await borrador();
    doc.deleteOne = async () => {};
    assert.equal((await cob.eliminar(String(doc._id))).estado, 'BORRADOR');
    const enviada = await borrador();
    await cob.ejecutar(String(enviada._id));
    await assert.rejects(cob.eliminar(String(enviada._id)), (e) => e.output.statusCode === 409);
});
