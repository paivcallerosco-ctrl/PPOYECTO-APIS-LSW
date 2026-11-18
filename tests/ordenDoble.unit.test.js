// Orden doble en PMCC y Ratio Spread: dos peticiones de /ejecutar al mismo tiempo deben mandar UNA sola orden.
// Antes las dos leían BORRADOR y las dos mandaban la orden a Alpaca (comprobado con PMCC: 2 órdenes).
// No usan MongoDB ni Alpaca: el candado se simula en memoria igual que findOneAndUpdate. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import PMCC from '../src/api/v2/models/pmcc.js';
import RatioSpread from '../src/api/v2/models/ratioSpread.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as pmcc from '../src/api/v2/services/pmcc.service.js';
import * as ratio from '../src/api/v2/services/ejecucion.service.js';

const enDias = (d) => new Date(Date.now() + d * 864e5);
let enviadas;
let candado;

// Candado en memoria: findOneAndUpdate solo "aparta" si nadie lo apartó antes, como en MongoDB
const conCandado = (Model) => {
    Model.findOneAndUpdate = async () => { if (candado) return null; candado = true; return {}; };
    Model.updateOne = async () => { candado = false; return {}; };
};

beforeEach(() => {
    enviadas = [];
    candado = false;
    const ids = new Set();
    alpaca.enviarOrden = async (orden) => {
        await new Promise((r) => setTimeout(r, 5)); // la red tarda: deja que la otra petición avance
        if (ids.has(orden.client_order_id)) throw new Error('Alpaca: client_order_id must be unique');
        ids.add(orden.client_order_id);
        enviadas.push(orden);
        return { id: `orden-${enviadas.length}`, status: 'accepted' };
    };
});

const nuevaPMCC = () => {
    const doc = new PMCC({
        ticker: 'AAPL', estado: 'BORRADOR',
        mercado: { precio_subyacente: 343.9, T_leaps: 1.1, T_short: 0.1, tasa_libre_riesgo: 0.05, volatilidad: 0.3 },
        piernas: [
            { accion: 'COMPRA', tipo: 'CALL', strike: 265, cantidad: 1, fecha_vencimiento: enDias(400), prima: 102, prima_origen: 'MERCADO', simbolo_occ: 'AAPL271217C00265000' },
            { accion: 'VENTA', tipo: 'CALL', strike: 370, cantidad: 1, fecha_vencimiento: enDias(35), prima: 1.95, prima_origen: 'MERCADO', simbolo_occ: 'AAPL261218C00370000' },
        ],
    });
    doc.save = async function () { return this; };
    return doc;
};

test('PMCC: dos /ejecutar al mismo tiempo → UNA orden con client_order_id y la otra petición 409', async () => {
    const base = nuevaPMCC();
    PMCC.findById = async () => { const d = new PMCC(base.toObject()); d.save = async function () { return this; }; return d; };
    conCandado(PMCC);
    const r = await Promise.allSettled([pmcc.ejecutar(String(base._id)), pmcc.ejecutar(String(base._id))]);
    assert.equal(enviadas.length, 1);
    assert.equal(enviadas[0].client_order_id, `pmcc-${base._id}-abrir`);
    assert.equal(r.find((x) => x.status === 'rejected').reason.output.statusCode, 409);
    assert.equal(candado, false);
});

test('PMCC: si la respuesta de Alpaca se perdió, el reintento recupera la orden por client_order_id', async () => {
    const doc = nuevaPMCC();
    PMCC.findById = async () => doc;
    conCandado(PMCC);
    alpaca.enviarOrden = async () => { throw new Error('Alpaca: client_order_id must be unique'); };
    alpaca.consultarOrdenPorClienteId = async (cid) => ({ id: 'la-que-ya-existia', status: 'new', client_order_id: cid });
    const r = await pmcc.ejecutar(String(doc._id));
    assert.equal(r.orden_id, 'la-que-ya-existia');
    assert.equal(doc.estado, 'ENVIADA');
});

const nuevoRatio = () => {
    const doc = new RatioSpread({
        ticker: 'AAPL', variante: 'BACKSPREAD', tipo_opcion: 'CALL', ratio: { corto: 1, largo: 2 }, estado: 'BORRADOR',
        mercado: { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.3 },
        piernas: [
            { accion: 'VENTA', tipo: 'CALL', strike: 100, cantidad: 1, simbolo_occ: 'AAPL270115C00100000' },
            { accion: 'COMPRA', tipo: 'CALL', strike: 110, cantidad: 2, simbolo_occ: 'AAPL270115C00110000' },
        ],
    });
    doc.save = async function () { return this; };
    return doc;
};

test('Ratio: dos /ejecutar al mismo tiempo → UNA orden y la otra petición 409', async () => {
    const base = nuevoRatio();
    RatioSpread.findById = async () => { const d = new RatioSpread(base.toObject()); d.save = async function () { return this; }; return d; };
    conCandado(RatioSpread);
    const r = await Promise.allSettled([ratio.ejecutar(String(base._id)), ratio.ejecutar(String(base._id))]);
    assert.equal(enviadas.length, 1);
    assert.equal(enviadas[0].client_order_id, `ratio-${base._id}-abrir-1`);
    assert.equal(r.find((x) => x.status === 'rejected').reason.output.statusCode, 409);
    assert.equal(candado, false);
});

test('Ratio: rechazo por patas descubiertas → vuelve a BORRADOR, 400, y el siguiente intento usa otro id', async () => {
    const doc = nuevoRatio();
    RatioSpread.findById = async () => doc;
    conCandado(RatioSpread);
    alpaca.enviarOrden = async () => { throw new Error('Alpaca: account not eligible for uncovered options'); };
    await assert.rejects(ratio.ejecutar(String(doc._id)), (e) => e.output.statusCode === 400);
    assert.equal(doc.estado, 'BORRADOR');
    assert.equal(doc.broker.intentos, 1);
    let enviada;
    alpaca.enviarOrden = async (o) => { enviada = o; return { id: 'o2', status: 'accepted' }; };
    await ratio.ejecutar(String(doc._id));
    assert.equal(enviada.client_order_id, `ratio-${doc._id}-abrir-2`);
});
