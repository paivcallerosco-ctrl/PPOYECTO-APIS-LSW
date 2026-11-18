// Pruebas de la ejecución en el broker de Gamma Scalping (gammaScalping.service.js → ejecutar, ordenEstado, ajustar y cerrar),
// incluido el switch de broker (cabecera x-broker: alpaca | webull | ibkr, y x-mode: offline) y las órdenes de ACCIONES
// de cobertura (cobertura inicial, rebalanceos y cierre) con su conciliación contra el broker.
// No usan MongoDB ni brokers reales: el documento vive en memoria (save no escribe) y los adaptadores son stubs.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as ibkr from '../src/api/v2/services/brokers/ibkr.adapter.js';
import { conContexto } from '../src/middlewares/contexto.middleware.js';
import GammaScalping from '../src/api/v2/models/GammaScalping.js';
import { ejecutar, ordenEstado, cerrar, ajustar, seguimiento } from '../src/api/v2/services/gammaScalping.service.js';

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

test('orden llena: pasa a ABIERTA con el precio real, reparte la prima y MANDA la cobertura inicial (vender ~13 acciones)', async () => {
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
    // La cobertura sale al broker como orden de mercado de acciones (antes solo se anotaba)
    assert.equal(enviadas.length, 2, 'straddle + cobertura inicial');
    assert.deepEqual(enviadas[1], {
        symbol: 'AAPL', qty: String(-doc.posicion_acciones), side: 'sell', type: 'market', time_in_force: 'day',
        client_order_id: `gamma-${ID}-cob`,
    });
    assert.equal(r.apertura.cobertura_inicial.enviada_al_broker, true);
    assert.equal(doc.ordenes_acciones.length, 1);
    assert.equal(doc.ordenes_acciones[0].motivo, 'COBERTURA_INICIAL');
    assert.equal(doc.ordenes_acciones[0].conciliada, false); // el broker todavía no confirma el llenado
});

test('si el broker rechaza la cobertura inicial, la posición queda ABIERTA sin acciones y lo avisa', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await ejecutar(ID);
    alpaca.enviarOrden = async () => { throw new Error('insufficient buying power'); };

    const r = await ordenEstado(ID, { precio_subyacente: 100 });

    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.posicion_acciones, 0);
    assert.equal(doc.caja_acciones, 0);
    assert.equal(doc.ordenes_acciones.length, 0);
    assert.equal(r.apertura.cobertura_inicial.enviada_al_broker, false);
    assert.match(r.apertura.cobertura_inicial.nota, /ajustar/);
});

test('GET /orden con solo_registro=true anota la cobertura inicial sin mandarla', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await ejecutar(ID);

    const r = await ordenEstado(ID, { precio_subyacente: 100, solo_registro: 'true' });

    assert.equal(enviadas.length, 1, 'solo el straddle');
    assert.ok(doc.posicion_acciones < 0);
    assert.equal(r.apertura.cobertura_inicial.enviada_al_broker, false);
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

    assert.equal(enviadas.length, 4, 'straddle, cobertura inicial, venta del straddle y cierre de las acciones');
    const o = enviadas[2];
    assert.equal(o.order_class, 'mleg');
    assert.equal(o.limit_price, '-15.00'); // negativo = crédito
    // Las acciones en corto se recompran con una orden de mercado
    assert.deepEqual(enviadas[3], {
        symbol: 'AAPL', qty: String(-acciones), side: 'buy', type: 'market', time_in_force: 'day',
        client_order_id: `gamma-${ID}-cerrar-acc`,
    });
    assert.equal(r.orden_acciones.id, 'orden-4');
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

test('cerrar: si el broker rechaza el cierre de las acciones, la posición se cierra igual y lo avisa', async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await ejecutar(ID);
    await ordenEstado(ID, { precio_subyacente: 100 });
    const normal = alpaca.enviarOrden;
    alpaca.enviarOrden = async (o) => { if (o.symbol === 'AAPL') throw new Error('not allowed to trade'); return normal(o); };

    const r = await cerrar(ID, { precio_subyacente: 100, valor_opciones: 12 });

    assert.equal(doc.estado, 'CERRADA');
    assert.equal(r.orden_acciones, undefined);
    assert.match(r.aviso, /ciérralas tú/);
});

// ---------- Rebalanceos (POST /:id/ajustar) con la orden de acciones en el broker ----------

// Posición ya abierta en Alpaca (straddle lleno y cobertura inicial mandada). findOneAndUpdate aplica el cambio como MongoDB.
const abiertaEnAlpaca = async () => {
    const doc = nuevaPosicion();
    usar(doc);
    prepararBroker({ orden: { status: 'filled', filled_qty: '1', filled_avg_price: '11.92' } });
    await ejecutar(ID);
    await ordenEstado(ID, { precio_subyacente: 100 });
    alpaca.consultarOrden = async () => ({ status: 'accepted', filled_qty: '0' }); // las de acciones siguen sin confirmar
    GammaScalping.findOneAndUpdate = async (_filtro, cambio) => {
        Object.assign(doc, cambio.$set);
        doc.ajustes.push(cambio.$push.ajustes);
        const nuevas = cambio.$push.ordenes_acciones;
        if (nuevas) doc.ordenes_acciones.push(...(nuevas.$each ?? [nuevas]));
        return doc;
    };
    enviadas.length = 0;
    return doc;
};

test('ajustar una posición abierta en Alpaca MANDA la orden de acciones y la anota como BROKER', async () => {
    const doc = await abiertaEnAlpaca();
    const antes = doc.posicion_acciones;

    // La acción sube a 106: la delta del straddle crece y hay que vender más acciones
    const r = await ajustar(ID, { precio_subyacente: 106 });

    assert.equal(r.rebalanceado, true);
    assert.equal(enviadas.length, 1);
    const o = enviadas[0];
    assert.equal(o.symbol, 'AAPL');
    assert.equal(o.side, 'sell');
    assert.equal(o.type, 'market');
    assert.equal(o.client_order_id, `gamma-${ID}-aj-1`);
    assert.equal(Number(o.qty), r.ajuste.cantidad_acciones);
    assert.equal(doc.posicion_acciones, antes - Number(o.qty));
    assert.equal(r.ajuste.enviada_al_broker, true);
    assert.equal(doc.ajustes[0].origen, 'BROKER');
    assert.equal(doc.ajustes[0].orden_id, r.orden_acciones.id);
    assert.equal(doc.ordenes_acciones.at(-1).motivo, 'AJUSTE');
    assert.ok(Math.abs(r.seguimiento.delta.total) <= 1, 'después del ajuste queda delta neutral');
});

test('ajustar con solo_registro: true anota el ajuste sin mandar nada al broker', async () => {
    const doc = await abiertaEnAlpaca();

    const r = await ajustar(ID, { precio_subyacente: 106, solo_registro: true });

    assert.equal(r.rebalanceado, true);
    assert.equal(enviadas.length, 0);
    assert.equal(doc.ajustes[0].origen, 'MANUAL');
    assert.equal(r.orden_acciones, undefined);
});

test('ajustar: si el broker rechaza la orden de acciones, el libro no cambia', async () => {
    const doc = await abiertaEnAlpaca();
    const antes = doc.posicion_acciones;
    alpaca.enviarOrden = async () => { throw new Error('insufficient buying power'); };

    await assert.rejects(ajustar(ID, { precio_subyacente: 106 }), (e) => e.output.statusCode === 422);
    assert.equal(doc.posicion_acciones, antes);
    assert.equal(doc.ajustes.length, 0);
});

test('ajustar dentro de la banda no manda ninguna orden', async () => {
    await abiertaEnAlpaca();

    const r = await ajustar(ID, { precio_subyacente: 100 });

    assert.equal(r.rebalanceado, false);
    assert.equal(enviadas.length, 0);
});

// ---------- Ajuste que cruza el cero (de corto a largo): Alpaca no deja voltear en UNA orden ----------
// Con la cobertura inicial la posición queda en CORTO (~−13 acciones). Si la acción cae a 90, la delta del straddle
// se vuelve muy negativa y hay que COMPRAR más de 13: eso cruza el cero y se manda en dos órdenes.

test('ajustar que cruza el cero manda DOS órdenes: primero deja las acciones en 0 y, ya llena, abre el otro lado', async () => {
    const doc = await abiertaEnAlpaca();
    const antes = doc.posicion_acciones;
    assert.ok(antes < 0, 'la cobertura inicial deja la posición en corto');
    alpaca.consultarOrden = async (id) => (id === 'orden-1'
        ? { status: 'filled', filled_qty: String(-antes), filled_avg_price: '90.10' }
        : { status: 'accepted', filled_qty: '0' });

    const r = await ajustar(ID, { precio_subyacente: 90 });

    assert.equal(r.rebalanceado, true);
    assert.equal(enviadas.length, 2);
    assert.equal(enviadas[0].side, 'buy');
    assert.equal(Number(enviadas[0].qty), -antes, 'la primera orden recompra exactamente el corto');
    assert.equal(enviadas[0].client_order_id, `gamma-${ID}-aj-1`);
    assert.equal(enviadas[1].side, 'buy');
    assert.equal(enviadas[1].client_order_id, `gamma-${ID}-aj-1-b`);
    assert.equal(Number(enviadas[0].qty) + Number(enviadas[1].qty), r.ajuste.cantidad_acciones);

    // UN solo ajuste en el historial, DOS órdenes en el libro; la primera ya quedó conciliada con su precio real
    assert.equal(doc.ajustes.length, 1);
    assert.equal(doc.ordenes_acciones.slice(-2).length, 2);
    const [primera, segunda] = doc.ordenes_acciones.slice(-2);
    assert.equal(primera.conciliada, true);
    assert.equal(primera.precio_ejecucion, 90.1);
    assert.equal(segunda.client_order_id, `gamma-${ID}-aj-1-b`);
    assert.ok(doc.posicion_acciones > 0, 'quedó en largo');
    assert.equal(r.ordenes_partidas.length, 2);
    assert.ok(Math.abs(r.seguimiento.delta.total) <= 1, 'después del ajuste queda delta neutral');
});

test('ajustar que cruza el cero: si la primera orden no se llena, NO manda la segunda y avisa', async () => {
    const doc = await abiertaEnAlpaca();
    const antes = doc.posicion_acciones;
    alpaca.consultarOrden = async (id) => (id === 'orden-1' ? { status: 'canceled', filled_qty: '0' } : { status: 'accepted', filled_qty: '0' });

    const r = await ajustar(ID, { precio_subyacente: 90 });

    assert.equal(enviadas.length, 1);
    assert.equal(Number(enviadas[0].qty), -antes);
    assert.equal(doc.posicion_acciones, 0, 'el libro solo anota la orden que sí se mandó');
    assert.equal(r.ordenes_partidas.length, 1);
    assert.match(r.aviso, /forzar/);
});

test('ajustar que cruza el cero: si el broker rechaza la segunda orden, queda anotada solo la primera y avisa', async () => {
    const doc = await abiertaEnAlpaca();
    alpaca.consultarOrden = async (id) => (id === 'orden-1' ? { status: 'filled', filled_qty: '13', filled_avg_price: '90' } : { status: 'accepted' });
    const enviar = alpaca.enviarOrden;
    alpaca.enviarOrden = async (o) => {
        if (o.client_order_id.endsWith('-b')) throw new Error('insufficient buying power');
        return enviar(o);
    };

    const r = await ajustar(ID, { precio_subyacente: 90 });

    assert.equal(enviadas.length, 1);
    assert.equal(doc.posicion_acciones, 0);
    assert.equal(doc.ajustes.length, 1);
    assert.match(r.aviso, /rechazó la segunda orden/);
});

// ---------- Conciliación del libro con el broker ----------

// Posición abierta en Alpaca con UNA orden de acciones sin confirmar: vender 10, anotada a 100
const conOrdenPendiente = () => {
    const doc = nuevaPosicion({
        estado: 'ABIERTA',
        apertura: { fecha: enDias(-1), precio_subyacente: 100, prima_neta: 11.92 },
        broker: { nombre: 'ALPACA', orden_id: 'orden-1', estado_orden: 'FILLED', cantidad_ejecutada: 1 },
        posicion_acciones: -10,
        caja_acciones: 1000,
        costos_acumulados: 0.05,
        ordenes_acciones: [{ motivo: 'AJUSTE', accion: 'VENTA', cantidad: 10, precio_estimado: 100, orden_id: 'acc-1', client_order_id: 'gamma-x-aj-1', estado_orden: 'ACCEPTED', conciliada: false }],
    });
    usar(doc);
    prepararBroker();
    const correcciones = [];
    GammaScalping.updateOne = async (filtro, cambio) => { correcciones.push({ filtro, cambio }); return { modifiedCount: 1 }; };
    return { doc, correcciones };
};

test('conciliación: la orden de acciones se llenó a otro precio → se corrige la caja con el precio real', async () => {
    const { correcciones } = conOrdenPendiente();
    alpaca.consultarOrden = async (id) => { assert.equal(id, 'acc-1'); return { status: 'filled', filled_qty: '10', filled_avg_price: '100.50' }; };

    await seguimiento(ID, { precio_subyacente: 100 });

    assert.equal(correcciones.length, 1);
    const { filtro, cambio } = correcciones[0];
    assert.equal(filtro.ordenes_acciones.$elemMatch.client_order_id, 'gamma-x-aj-1');
    // Se vendieron 10 a 100.50 y el libro decía 100 → entran 5 dólares más; las acciones no cambian
    assert.ok(Math.abs(cambio.$inc.caja_acciones - 5) < 1e-9);
    assert.equal(Math.abs(cambio.$inc.posicion_acciones), 0);
    assert.equal(cambio.$set['ordenes_acciones.$.conciliada'], true);
    assert.equal(cambio.$set['ordenes_acciones.$.precio_ejecucion'], 100.5);
});

test('conciliación: la orden de acciones se canceló sin llenarse → se deshace del libro', async () => {
    const { correcciones } = conOrdenPendiente();
    alpaca.consultarOrden = async () => ({ status: 'canceled', filled_qty: '0' });

    await seguimiento(ID, { precio_subyacente: 100 });

    const { cambio } = correcciones[0];
    assert.equal(cambio.$inc.posicion_acciones, 10);          // las 10 que "se habían vendido" regresan
    assert.equal(cambio.$inc.caja_acciones, -1000);           // y el efectivo que se había anotado se quita
    assert.ok(Math.abs(cambio.$inc.costos_acumulados + 0.05) < 1e-9);
    assert.equal(cambio.$set['ordenes_acciones.$.estado_orden'], 'CANCELED');
});

test('conciliación: si la orden sigue viva o el broker no responde, el libro no se toca y el seguimiento responde', async () => {
    const { correcciones } = conOrdenPendiente();
    alpaca.consultarOrden = async () => ({ status: 'accepted', filled_qty: '0' });
    const r = await seguimiento(ID, { precio_subyacente: 100 });
    assert.equal(correcciones.length, 0);
    assert.equal(r.ordenes_acciones_sin_confirmar, 1);
    assert.equal(r.cobertura_en_broker, true);

    alpaca.consultarOrden = async () => { const e = new Error('Alpaca caído'); e.isBoom = true; throw e; };
    const r2 = await seguimiento(ID, { precio_subyacente: 100 });
    assert.equal(correcciones.length, 0);
    assert.equal(r2.delta.acciones_en_cartera, -10);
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

    assert.equal(enviadasIbkr.length, 4, 'straddle, cobertura inicial, venta del straddle y cierre de acciones: todo en IBKR');
    assert.equal(enviadas.length, 0, 'Alpaca no debe recibir nada');
    assert.equal(enviadasIbkr[1].client_order_id, `gamma-${ID}-cob`);
    assert.ok(enviadasIbkr[2].legs.every((l) => l.position_intent === 'sell_to_close'));
    assert.equal(enviadasIbkr[3].client_order_id, `gamma-${ID}-cerrar-acc`);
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
