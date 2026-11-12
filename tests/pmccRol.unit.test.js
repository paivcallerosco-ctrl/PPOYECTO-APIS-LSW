// Pruebas unitarias del rol del PMCC (pmcc.service.js → rolar y seguimiento).
// Revisan que la PMCC NO cambie cuando se envía la orden del rol, sino hasta que Alpaca la reporta llena.
// No usan MongoDB ni Alpaca: el documento vive en memoria (save no escribe) y el broker es un stub.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import PMCC from '../src/api/v1/models/pmcc.js';
import { construirOCC } from '../src/api/v1/utils/occ.js';
import { rolar, seguimiento } from '../src/api/v1/services/pmcc.service.js';

const ID = '6af33c2ff9f2bf7755f1b000';
const enDias = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const occ = (fecha, strike) => construirOCC({ ticker: 'AAPL', fecha_vencimiento: new Date(fecha), tipo: 'CALL', strike });

const VENC_VIEJO = enDias(20);
const VENC_NUEVO = enDias(35);
const OCC_VIEJO = occ(VENC_VIEJO, 370);
const OCC_NUEVO = occ(VENC_NUEVO, 380);

// PMCC ABIERTA: LEAPS 265 (prima 102) y corto 370 (prima 1.95); débito 100.05
const nuevaPMCC = () => {
    const doc = new PMCC({
        _id: ID,
        ticker: 'AAPL',
        estado: 'ABIERTA',
        mercado: { precio_subyacente: 343.9, T_leaps: 1.1, T_short: 0.05, tasa_libre_riesgo: 0.05, volatilidad: 0.3 },
        piernas: [
            { accion: 'COMPRA', tipo: 'CALL', strike: 265, cantidad: 1, fecha_vencimiento: enDias(400), prima: 102, prima_origen: 'MERCADO', simbolo_occ: occ(enDias(400), 265) },
            { accion: 'VENTA', tipo: 'CALL', strike: 370, cantidad: 1, fecha_vencimiento: VENC_VIEJO, prima: 1.95, prima_origen: 'MERCADO', simbolo_occ: OCC_VIEJO },
        ],
        analisis: { debito_neto: 100.05 },
        broker: { nombre: 'ALPACA', orden_id: 'orden-apertura', estado_orden: 'FILLED' },
    });
    doc.save = async function guardar() { return this; }; // sin MongoDB
    return doc;
};

// Cadenas: la ventana 30-45 días trae el corto nuevo (380, delta 0.30, mid 3.10);
// la del vencimiento actual trae el corto viejo (370, mid 1.10)
const enviadas = [];
const prepararBroker = ({ statusEnvio = 'accepted' } = {}) => {
    enviadas.length = 0;
    alpaca.obtenerSpot = async () => ({ AAPL: 343.9 });
    alpaca.obtenerCadena = async (_t, opciones) => (opciones.vencimiento
        ? { snapshots: { [OCC_VIEJO]: { latestQuote: { bp: 1.0, ap: 1.2 }, greeks: { delta: 0.12 } } } }
        : { snapshots: { [OCC_NUEVO]: { latestQuote: { bp: 3.0, ap: 3.2 }, greeks: { delta: 0.30 }, impliedVolatility: 0.28 } } });
    alpaca.enviarOrden = async (orden) => { enviadas.push(orden); return { id: `rol-${enviadas.length}`, status: statusEnvio }; };
};
const usar = (doc) => {
    PMCC.findById = async () => doc;
    // Candado de ordenSegura (apartar/liberar): sin MongoDB siempre se puede apartar
    PMCC.findOneAndUpdate = async () => ({});
    PMCC.updateOne = async () => ({});
};
const corto = (doc) => doc.piernas.find((p) => p.accion === 'VENTA');

test('rolar envía la orden pero deja la PMCC igual: el rol queda PENDIENTE', async () => {
    const doc = nuevaPMCC();
    usar(doc);ds
    prepararBroker();

    const r = await rolar(ID, {});

    assert.equal(r.estado_rol, 'PENDIENTE');
    assert.equal(r.orden_id, 'rol-1');
    assert.equal(r.debito_acumulado, 98.05);              // 100.05 + 1.10 − 3.10
    assert.equal(enviadas[0].limit_price, '-2.00');        // crédito del rol
    assert.deepEqual(enviadas[0].legs.map((l) => l.position_intent), ['buy_to_close', 'sell_to_open']);
    // La pierna corta y el análisis NO cambian todavía
    assert.equal(corto(doc).strike, 370);
    assert.equal(corto(doc).simbolo_occ, OCC_VIEJO);
    assert.equal(doc.analisis.debito_neto, 100.05);
    assert.equal(doc.rolls.length, 1);
    assert.equal(doc.rolls[0].estado, 'PENDIENTE');
    assert.equal(doc.rolls[0].corto_nuevo.simbolo_occ, OCC_NUEVO);
});

test('con un rol PENDIENTE, rolar otra vez da 409 y no manda otra orden', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    prepararBroker();
    await rolar(ID, {});

    await assert.rejects(rolar(ID, {}), (e) => e.output.statusCode === 409 && /rol pendiente/.test(e.message));
    assert.equal(enviadas.length, 1);
});

test('seguimiento: orden del rol todavía abierta → sigue PENDIENTE y la PMCC igual', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    prepararBroker();
    await rolar(ID, {});

    alpaca.consultarOrden = async () => ({ id: 'rol-1', status: 'new', filled_qty: '0' });
    const s = await seguimiento(ID);

    assert.equal(s.rol.estado, 'PENDIENTE');
    assert.equal(s.rol.estado_orden, 'new');
    assert.equal(corto(doc).strike, 370);
});

test('seguimiento: orden del rol LLENA → cambia la pierna corta y el análisis (APLICADO)', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    prepararBroker();
    await rolar(ID, {});

    alpaca.consultarOrden = async () => ({ id: 'rol-1', status: 'filled', filled_qty: '1', filled_avg_price: '-2.05' });
    const s = await seguimiento(ID);

    assert.equal(s.estado, 'ABIERTA');
    assert.equal(s.rol.estado, 'APLICADO');
    assert.equal(corto(doc).strike, 380);
    assert.equal(corto(doc).simbolo_occ, OCC_NUEVO);
    assert.equal(corto(doc).prima, 3.1);
    assert.equal(corto(doc).volatilidad, 0.28);
    assert.equal(doc.analisis.debito_neto, 98.05);
    assert.equal(doc.analisis.ancho_strikes, 115);
    assert.equal(doc.rolls[0].precio_ejecucion, -2.05);
    assert.ok(doc.rolls[0].aplicado_en instanceof Date);
    assert.equal(doc.piernas.find((p) => p.accion === 'COMPRA').strike, 265); // la LEAPS no se toca
});

test('seguimiento: orden del rol CANCELADA sin llenar → CANCELADO, PMCC igual y se puede rolar de nuevo', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    prepararBroker();
    await rolar(ID, {});

    alpaca.consultarOrden = async () => ({ id: 'rol-1', status: 'canceled', filled_qty: '0' });
    const s = await seguimiento(ID);

    assert.equal(s.rol.estado, 'CANCELADO');
    assert.equal(corto(doc).strike, 370);
    assert.equal(doc.analisis.debito_neto, 100.05);

    const otra = await rolar(ID, {});
    assert.equal(otra.estado_rol, 'PENDIENTE');
    assert.equal(enviadas.length, 2);
});

test('si Alpaca ya responde "filled" al enviar, el rol se aplica de inmediato', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    prepararBroker({ statusEnvio: 'filled' });

    const r = await rolar(ID, {});

    assert.equal(r.estado_rol, 'APLICADO');
    assert.equal(corto(doc).strike, 380);
    assert.equal(doc.analisis.debito_neto, 98.05);
});

test('un rol guardado antes de este cambio (sin campo estado) cuenta como APLICADO y no bloquea', async () => {
    const doc = nuevaPMCC();
    doc.rolls.push({ orden_id: 'viejo', estado_orden: 'accepted' });
    assert.equal(doc.rolls[0].estado, 'APLICADO');
    usar(doc);
    prepararBroker();

    const r = await rolar(ID, {});
    assert.equal(r.estado_rol, 'PENDIENTE');
});