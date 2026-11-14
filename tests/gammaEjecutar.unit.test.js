// Pruebas de la ejecución en el broker de Gamma Scalping (gammaScalping.service.js → ejecutar, ordenEstado y cerrar),
// incluido el switch de broker (cabecera x-broker: alpaca | webull | ibkr, y x-mode: offline).
// No usan MongoDB ni brokers reales: el documento vive en memoria (save no escribe) y los adaptadores son stubs.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import * as ibkr from '../src/api/v1/services/brokers/ibkr.adapter.js';
import { conContexto } from '../src/middlewares/contexto.middleware.js';
import GammaScalping from '../src/api/v1/models/GammaScalping.js';
import { ejecutar, ordenEstado, cerrar } from '../src/api/v1/services/gammaScalping.service.js';

const ID = '6af33c2ff9f2bf7755f1b222';
const enDias = (d) => new Date(Date.now() + d * 864e5);

// Straddle 100 en BORRADOR con primas de MERCADO (call 6.58 + put 5.34 = 11.92 de débito)
const nuevaPosicion = (extra = {}) => {
    const doc = new GammaScalping({
        _id: ID,
        ticker: 'AAPL',
        estructura: 'STRADDLE',
        strike: 100,
        piernas: [
            { accion: 'COMPRA', tipo: 'CALL', strike: 100, cantidad: 1, prima: 6.58, iv: 0.3, fecha_vencimiento: enDias(90), prima_origen: 'MERCADO' },
            { accion: 'COMPRA', tipo: 'PUT', strike: 100, cantidad: 1, prima: 5.34, iv: 0.3, fecha_vencimiento: enDias(90), prima_origen: 'MERCADO' },
        ],
        fecha_vencimiento: enDias(90),
        cantidad_contratos: 1,
        accion_inicial: 'COMPRA',
        mercado: { precio_subyacente: 100, tasa_libre_riesgo: 0.05, volatilidad: 0.3 },
        estado: 'BORRADOR',
        ...extra,
    });
    doc.save = async function guardar() { return this; }; // sin MongoDB
    return doc;
};

const enviadas = [];
const prepararBroker = ({ poder = 100000, statusEnvio = 'accepted', orden = null } = {}) => {
    enviadas.length = 0;
    alpaca.obtenerCuenta = async () => ({ options_buying_power: String(poder) });
    alpaca.obtenerSpot = async () => ({ AAPL: 100 });
    alpaca.enviarOrden = async (o) => { enviadas.push(o); return { id: `orden-${enviadas.length}`, status: statusEnvio }; };
    alpaca.consultarOrden = async () => orden ?? { status: 'accepted', filled_qty: '0' };
};
const usar = (doc) => {
    GammaScalping.findById = async () => doc;
    // Candado de ordenSegura (apartar/liberar): sin MongoDB siempre se puede apartar
    GammaScalping.findOneAndUpdate = async () => ({});
    GammaScalping.updateOne = async () => ({});
};

test('ejecutar manda UNA orden mleg límite con las dos compras y deja la posición ENVIADA', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();

    const r = await ejecutar(ID);

    assert.equal(enviadas.length, 1);
    const o = enviadas[0];
    assert.equal(o.order_class, 'mleg');
    assert.equal(o.type, 'limit');
    assert.equal(o.limit_price, '11.92');
    assert.equal(o.qty, '1');
    assert.equal(o.client_order_id, `gamma-${ID}-abrir`);
    assert.equal(o.legs.length, 2);
    assert.ok(o.legs.every((l) => l.side === 'buy' && l.position_intent === 'buy_to_open' && l.ratio_qty === '1'));
    assert.match(o.legs[0].symbol, /^AAPL\d{6}C00100000$/);
    assert.match(o.legs[1].symbol, /^AAPL\d{6}P00100000$/);

    assert.equal(r.estado, 'ENVIADA');
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(doc.broker.orden_id, 'orden-1');
    assert.equal(doc.broker.precio_limite, 11.92);
});

test('ejecutar rechaza (422) si las primas vienen del modelo y no manda nada', async () => {
    const doc = nuevaPosicion();
    doc.piernas[0].prima_origen = 'MODELO';
    usar(doc);
    prepararBroker();

    await assert.rejects(ejecutar(ID), (e) => e.output.statusCode === 422 && /modelo/i.test(e.message));
    assert.equal(enviadas.length, 0);
    assert.equal(doc.estado, 'BORRADOR');
});

test('ejecutar rechaza (422) si no alcanza el poder de compra', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ poder: 500 }); // el straddle cuesta 1,192

    await assert.rejects(ejecutar(ID), (e) => e.output.statusCode === 422 && /poder de compra/i.test(e.message));
    assert.equal(enviadas.length, 0);
});

test('ejecutar rechaza (409) si la posición no está en BORRADOR', async () => {
    const doc = nuevaPosicion({ estado: 'ABIERTA' });
    usar(doc);
    prepararBroker();

    await assert.rejects(ejecutar(ID), (e) => e.output.statusCode === 409);
    assert.equal(enviadas.length, 0);
});

test('orden pendiente: la posición sigue ENVIADA y no se registra apertura', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    await ejecutar(ID);

    const r = await ordenEstado(ID);

    assert.equal(r.llenada, false);
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(doc.posicion_acciones, 0);
});

test('orden llena: pasa a ABIERTA con el precio real, reparte la prima y anota la cobertura inicial (vender 13)', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '12.20' } });
    await ejecutar(ID);

    const r = await ordenEstado(ID, { precio_subyacente: 100 });

    assert.equal(r.llenada, true);
    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.broker.precio_ejecucion, 12.2);
    // Las primas se escalan para sumar lo que de verdad se pagó
    const primaNeta = doc.piernas.reduce((a, p) => a + p.prima, 0);
    assert.ok(Math.abs(primaNeta - 12.2) < 1e-9, `prima neta ${primaNeta}`);
    assert.ok(Math.abs(doc.apertura.prima_neta - 12.2) < 1e-9);
    // Caso de referencia: straddle ATM con 90 días → delta ≈ +0.12 → vender ~13 acciones
    assert.ok(doc.posicion_acciones <= -10 && doc.posicion_acciones >= -16, `acciones ${doc.posicion_acciones}`);
    assert.equal(doc.caja_acciones, -doc.posicion_acciones * 100);
    assert.equal(r.apertura.cobertura_inicial.accion, 'VENTA');
});

test('orden cancelada sin llenar: queda CANCELADA', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'canceled', filled_qty: '0' } });
    await ejecutar(ID);

    const r = await ordenEstado(ID);

    assert.equal(r.estado, 'CANCELADA');
    assert.equal(doc.estado, 'CANCELADA');
});

test('cerrar una posición abierta por Alpaca manda la venta (sell_to_close, crédito) y calcula el P/L', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await ejecutar(ID);
    await ordenEstado(ID, { precio_subyacente: 100 });
    const acciones = doc.posicion_acciones; // −13

    // Se vende el straddle a 15.00 por acción con la acción en 105
    const r = await cerrar(ID, { precio_subyacente: 105, valor_opciones: 15 });

    assert.equal(enviadas.length, 2);
    const o = enviadas[1];
    assert.equal(o.order_class, 'mleg');
    assert.equal(o.limit_price, '-15.00'); // negativo = crédito
    assert.ok(o.legs.every((l) => l.side === 'sell' && l.position_intent === 'sell_to_close'));
    assert.equal(o.client_order_id, `gamma-${ID}-cerrar`);

    assert.equal(doc.estado, 'CERRADA');
    assert.equal(doc.posicion_acciones, 0);
    // Opciones: (15 − 11.92) × 100 = +308. Acciones: vendidas en corto a 100 y recompradas a 105 → −5 × |acciones|
    assert.ok(Math.abs(r.cierre.pl_opciones - 308) < 0.01, `pl_opciones ${r.cierre.pl_opciones}`);
    assert.ok(Math.abs(r.cierre.pl_acciones - 5 * acciones) < 0.01, `pl_acciones ${r.cierre.pl_acciones}`);
    assert.ok(Math.abs(r.cierre.pl_total - (r.cierre.pl_opciones + r.cierre.pl_acciones - r.cierre.costos)) < 1e-6);
});

test('cerrar una posición abierta a mano (abrir: true) no manda nada al broker', async () => {
    const doc = nuevaPosicion({ estado: 'ABIERTA', apertura: { fecha: enDias(-1), precio_subyacente: 100, prima_neta: 11.92 }, posicion_acciones: -13, caja_acciones: 1300 });
    usar(doc);
    prepararBroker();

    const r = await cerrar(ID, { precio_subyacente: 100, valor_opciones: 12 });

    assert.equal(enviadas.length, 0);
    assert.equal(r.estado, 'CERRADA');
    assert.equal(r.cierre.origen_valor, 'MANUAL');
    assert.ok(Math.abs(r.cierre.pl_opciones - 8) < 0.01);
    assert.ok(Math.abs(r.cierre.pl_acciones - 0) < 0.01);
});

test('cerrar rechaza (409) si la posición no está ABIERTA', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();

    await assert.rejects(cerrar(ID, { precio_subyacente: 100 }), (e) => e.output.statusCode === 409);
});

// ---------- Switch de broker (x-broker) ----------

const enviadasIbkr = [];
const prepararIbkr = ({ orden = null } = {}) => {
    enviadasIbkr.length = 0;
    ibkr.obtenerCuenta = async () => ({ options_buying_power: '100000' });
    ibkr.obtenerSpot = async () => ({ AAPL: 100 });
    ibkr.enviarOrden = async (o) => { enviadasIbkr.push(o); return { id: `ibkr-${enviadasIbkr.length}`, status: 'accepted' }; };
    ibkr.consultarOrden = async () => orden ?? { status: 'accepted', filled_qty: '0' };
};

test('x-broker: ibkr → ejecutar manda la orden a IBKR (no a Alpaca) y guarda broker.nombre = IBKR', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    prepararIbkr();

    const r = await conContexto({ broker: 'ibkr' }, () => ejecutar(ID));

    assert.equal(enviadasIbkr.length, 1);
    assert.equal(enviadas.length, 0, 'Alpaca no debe recibir nada');
    assert.equal(enviadasIbkr[0].order_class, 'mleg');
    assert.equal(doc.broker.nombre, 'IBKR');
    assert.equal(r.broker, 'IBKR');
    assert.equal(doc.estado, 'ENVIADA');
});

test('sin x-broker la orden va a Alpaca y se guarda broker.nombre = ALPACA', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    prepararIbkr();

    const r = await ejecutar(ID);

    assert.equal(enviadas.length, 1);
    assert.equal(enviadasIbkr.length, 0);
    assert.equal(doc.broker.nombre, 'ALPACA');
    assert.equal(r.broker, 'ALPACA');
});

test('GET /orden sin cabecera consulta el broker donde se mandó (IBKR), no Alpaca', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'accepted', filled_qty: '0' } });
    prepararIbkr({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await conContexto({ broker: 'ibkr' }, () => ejecutar(ID));

    const r = await ordenEstado(ID, { precio_subyacente: 100 }); // sin x-broker

    assert.equal(r.llenada, true, 'debe leer la orden llena de IBKR');
    assert.equal(r.broker, 'IBKR');
    assert.equal(doc.estado, 'ABIERTA');
});

test('GET /orden con x-broker distinto al de la orden → 409 y no consulta a ningún broker', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    prepararIbkr();
    await conContexto({ broker: 'ibkr' }, () => ejecutar(ID));
    let consultas = 0;
    alpaca.consultarOrden = async () => { consultas += 1; return { status: 'filled' }; };
    ibkr.consultarOrden = async () => { consultas += 1; return { status: 'filled' }; };

    await assert.rejects(conContexto({ broker: 'alpaca' }, () => ordenEstado(ID)), (e) => e.output.statusCode === 409);
    assert.equal(consultas, 0);
    assert.equal(doc.estado, 'ENVIADA');
});

test('cerrar una posición abierta en IBKR manda la venta a IBKR y el cierre queda con origen IBKR', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    prepararIbkr({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await conContexto({ broker: 'ibkr' }, () => ejecutar(ID));
    await ordenEstado(ID, { precio_subyacente: 100 });

    const r = await cerrar(ID, { precio_subyacente: 100, valor_opciones: 12 }); // sin x-broker

    assert.equal(enviadasIbkr.length, 2, 'apertura y cierre en IBKR');
    assert.equal(enviadas.length, 0, 'Alpaca no debe recibir nada');
    assert.ok(enviadasIbkr[1].legs.every((l) => l.position_intent === 'sell_to_close'));
    assert.equal(r.cierre.origen_valor, 'IBKR');
    assert.equal(doc.estado, 'CERRADA');
});

test('x-mode: offline → ejecutar responde 409 y no manda nada', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker();
    prepararIbkr();

    await assert.rejects(conContexto({ mode: 'offline' }, () => ejecutar(ID)), (e) => e.output.statusCode === 409);
    assert.equal(enviadas.length + enviadasIbkr.length, 0);
    assert.equal(doc.estado, 'BORRADOR');
});
