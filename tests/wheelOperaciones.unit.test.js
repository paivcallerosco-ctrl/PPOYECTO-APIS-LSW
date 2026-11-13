// Pruebas de las operaciones nuevas de The Wheel (wheel.service.js):
//   - ejecutar no manda dos órdenes aunque se llame dos veces al mismo tiempo (candado + client_order_id)
//   - cerrar antes del vencimiento (recompra), rolar y detectar asignaciones/expiraciones en Alpaca
//   - P/L y costo base con opciones recompradas
// No usan MongoDB ni Alpaca: la base es un objeto en memoria y el broker son stubs. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Posicion from '../src/api/v1/models/Posicion.js';
import * as alpaca from '../src/api/v1/services/brokers/alpaca.adapter.js';
import * as wheel from '../src/api/v1/services/wheel.service.js';
import { construirOCC } from '../src/api/v1/utils/occ.js';

const enDias = (d) => new Date(Date.now() + d * 864e5);
const iso = (d) => d.toISOString().slice(0, 10);
const occ = (tipo, fecha, strike) => construirOCC({ ticker: 'AAPL', fecha_vencimiento: fecha, tipo, strike });

const VENCE = new Date(`${iso(enDias(20))}T00:00:00Z`);
const OCC_ACTUAL = occ('PUT', VENCE, 330);

const nueva = (o = {}) => new Posicion({
    ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ABIERTA', strike: 330, fecha_vencimiento: VENCE,
    prima_cobrada: 4.15, contratos: 1, fecha_apertura: enDias(-10), ciclo_id: 'C1', ...o,
});
const real = (o = {}) => nueva({ simbolo_occ: OCC_ACTUAL, broker: { nombre: 'ALPACA', orden_id: 'orden-apertura' }, ...o });

// "Base de datos" en memoria con el candado atómico de findOneAndUpdate
let candado;
let guardadas;
let enviadas;
const sesion = { startTransaction() {}, abortTransaction: async () => {}, commitTransaction: async () => {}, endSession() {} };
const mongoCon = (posiciones) => {
    const r = Promise.resolve(posiciones);
    r.sort = async () => posiciones;
    r.session = async () => posiciones;
    Posicion.find = () => r;
};

beforeEach(() => {
    candado = false;
    guardadas = [];
    enviadas = [];
    Posicion.findOneAndUpdate = async () => {
        if (candado) return null;  // otra petición ya apartó la posición
        candado = true;
        return {};
    };
    Posicion.updateOne = async () => { candado = false; return {}; };
    Posicion.prototype.save = async function () { guardadas.push(this); return this; };
    mongoose.startSession = async () => sesion;
    mongoCon([]);
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '100000' });
    alpaca.obtenerPosiciones = async () => [];
    alpaca.obtenerSpot = async () => ({ AAPL: 345 });
    alpaca.obtenerCadena = async () => ({ snapshots: { [OCC_ACTUAL]: { latestQuote: { bp: 1.9, ap: 2.1 } } } });
    // Alpaca de mentira: rechaza un client_order_id repetido, como el real
    const ids = new Set();
    alpaca.enviarOrden = async (orden) => {
        await new Promise((r) => setTimeout(r, 5)); // la red tarda: deja que la otra petición avance
        if (ids.has(orden.client_order_id)) throw new Error('Alpaca: client_order_id must be unique');
        ids.add(orden.client_order_id);
        enviadas.push(orden);
        return { id: `orden-${enviadas.length}`, status: 'accepted', client_order_id: orden.client_order_id };
    };
});

// ---------- Orden doble en /ejecutar ----------

test('ejecutar dos veces al mismo tiempo: UNA orden a Alpaca, la otra petición recibe 409', async () => {
    const base = nueva({ estado: 'BORRADOR' });
    Posicion.findById = async () => new Posicion(base.toObject());

    const r = await Promise.allSettled([wheel.ejecutar(String(base._id)), wheel.ejecutar(String(base._id))]);

    assert.equal(enviadas.length, 1);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    const fallo = r.find((x) => x.status === 'rejected');
    assert.equal(fallo.reason.output.statusCode, 409);
    assert.equal(enviadas[0].client_order_id, `wheel-${base._id}-abrir`);
    assert.equal(candado, false, 'el candado se libera al terminar');
});

test('ejecutar: si Alpaca ya tenía la orden (respuesta perdida), la recupera por client_order_id y no manda otra', async () => {
    const doc = nueva({ estado: 'BORRADOR' });
    Posicion.findById = async () => doc;
    alpaca.enviarOrden = async () => { throw new Error('Alpaca: client_order_id must be unique'); };
    alpaca.consultarOrdenPorClienteId = async (cid) => ({ id: 'orden-que-ya-existia', status: 'new', client_order_id: cid });

    const r = await wheel.ejecutar(String(doc._id));
    assert.equal(r.orden_id, 'orden-que-ya-existia');
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(doc.broker.orden_id, 'orden-que-ya-existia');
});

test('ejecutar: si algo falla antes de mandar (422), el candado se libera y se puede reintentar', async () => {
    Posicion.findById = async () => nueva({ estado: 'BORRADOR', strike: 400, prima_cobrada: 1 });
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '500' });
    await assert.rejects(wheel.ejecutar(String(new mongoose.Types.ObjectId())), (e) => e.output.statusCode === 422);
    assert.equal(candado, false);
    assert.equal(enviadas.length, 0);
});

// ---------- Cerrar antes del vencimiento ----------

test('cerrar (simulada): recompra a 0.70 un put vendido a 1.42 → RECOMPRADA con ganancia 72', async () => {
    const doc = nueva({ prima_cobrada: 1.42 });
    Posicion.findById = async () => doc;
    const r = await wheel.cerrar(String(doc._id), { precio_limite: 0.7 });
    assert.equal(doc.estado, 'RECOMPRADA');
    assert.equal(doc.prima_recompra, 0.7);
    assert.equal(r.ganancia_realizada, 72);
    assert.equal(enviadas.length, 0);
});

test('cerrar (Alpaca): manda buy_to_close al MID y la posición sigue ABIERTA hasta que se llena', async () => {
    const doc = real();
    Posicion.findById = async () => doc;
    const r = await wheel.cerrar(String(doc._id));

    assert.equal(enviadas.length, 1);
    assert.equal(enviadas[0].side, 'buy');
    assert.equal(enviadas[0].position_intent, 'buy_to_close');
    assert.equal(enviadas[0].limit_price, '2.00');           // mid de 1.90 / 2.10
    assert.equal(enviadas[0].client_order_id, `wheel-${doc._id}-cerrar-1`);
    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(r.operacion.estado, 'PENDIENTE');
    assert.equal(r.ganancia_si_se_llena, 215);               // (4.15 − 2.00) × 100

    // Una segunda recompra mientras la primera espera → 409 y no se manda nada
    await assert.rejects(wheel.cerrar(String(doc._id)), (e) => e.output.statusCode === 409);
    assert.equal(enviadas.length, 1);

    // Alpaca la llena a 1.95 → RECOMPRADA
    alpaca.consultarOrden = async () => ({ id: 'orden-1', status: 'filled', filled_qty: '1', filled_avg_price: '1.95' });
    const s = await wheel.seguimiento(String(doc._id));
    assert.equal(s.estado, 'RECOMPRADA');
    assert.equal(doc.prima_recompra, 1.95);
    assert.equal(s.operacion.estado, 'APLICADA');
});

test('cerrar (Alpaca): si la orden se cancela, la posición queda ABIERTA y se puede volver a cerrar', async () => {
    const doc = real();
    Posicion.findById = async () => doc;
    await wheel.cerrar(String(doc._id));
    alpaca.consultarOrden = async () => ({ id: 'orden-1', status: 'canceled', filled_qty: '0' });
    const s = await wheel.seguimiento(String(doc._id));
    assert.equal(s.estado, 'ABIERTA');
    assert.equal(s.operacion.estado, 'CANCELADA');

    await wheel.cerrar(String(doc._id), { precio_limite: 2.05 });
    assert.equal(enviadas.length, 2);
    assert.equal(enviadas[1].client_order_id, `wheel-${doc._id}-cerrar-2`);
});

test('cerrar: una posición que no está ABIERTA → 409; ACCIONES → 400', async () => {
    Posicion.findById = async () => nueva({ estado: 'EXPIRADA' });
    await assert.rejects(wheel.cerrar(String(new mongoose.Types.ObjectId()), { precio_limite: 1 }), (e) => e.output.statusCode === 409);
    Posicion.findById = async () => nueva({ tipo_operacion: 'ACCIONES', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 330 });
    await assert.rejects(wheel.cerrar(String(new mongoose.Types.ObjectId())), (e) => e.output.statusCode === 400);
});

// ---------- Rolar ----------

const NUEVO_VENCE = enDias(38);
const cadenaRol = () => ({
    snapshots: {
        [OCC_ACTUAL]: { latestQuote: { bp: 1.9, ap: 2.1 } },
        [occ('PUT', NUEVO_VENCE, 320)]: { latestQuote: { bp: 3.9, ap: 4.1 }, greeks: { delta: -0.29 } }, // el bueno
        [occ('PUT', NUEVO_VENCE, 335)]: { latestQuote: { bp: 7.0, ap: 7.2 }, greeks: { delta: -0.31 } }, // strike > actual
        [occ('PUT', NUEVO_VENCE, 300)]: { latestQuote: { bp: 1.0, ap: 1.1 }, greeks: { delta: -0.12 } }, // delta baja
    },
});

test('rolar (Alpaca): escoge el put 320 (delta 0.29, strike ≤ 330) y manda UNA orden mleg con crédito', async () => {
    const doc = real();
    Posicion.findById = async () => doc;
    alpaca.obtenerCadena = async () => cadenaRol();
    const r = await wheel.rolar(String(doc._id));

    assert.equal(enviadas.length, 1);
    const o = enviadas[0];
    assert.equal(o.order_class, 'mleg');
    assert.equal(o.limit_price, '-2.00');                     // 2.00 − 4.00: negativo = crédito
    assert.deepEqual(o.legs.map((l) => [l.symbol, l.position_intent]), [
        [OCC_ACTUAL, 'buy_to_close'], [occ('PUT', NUEVO_VENCE, 320), 'sell_to_open'],
    ]);
    assert.equal(r.credito_estimado, 200);
    assert.equal(doc.estado, 'ABIERTA');                       // no cambia hasta que se llene
    assert.equal(r.operacion.nuevo.strike, 320);
});

test('rolar (Alpaca): al llenarse, la vieja queda RECOMPRADA y se crea la nueva ABIERTA en el mismo ciclo', async () => {
    const doc = real();
    Posicion.findById = async () => doc;
    alpaca.obtenerCadena = async () => cadenaRol();
    await wheel.rolar(String(doc._id));

    const nuevoOcc = occ('PUT', NUEVO_VENCE, 320);
    alpaca.consultarOrden = async () => ({
        id: 'orden-1', status: 'filled', filled_qty: '1', filled_avg_price: '-2.05',
        legs: [{ symbol: OCC_ACTUAL, filled_avg_price: '1.98' }, { symbol: nuevoOcc, filled_avg_price: '4.03' }],
    });
    const s = await wheel.seguimiento(String(doc._id));

    assert.equal(doc.estado, 'RECOMPRADA');
    assert.equal(doc.prima_recompra, 1.98);
    const n = s.nueva_posicion;
    assert.equal(n.estado, 'ABIERTA');
    assert.equal(n.ciclo_id, 'C1');
    assert.equal(n.strike, 320);
    assert.equal(n.prima_cobrada, 4.03);
    assert.equal(n.simbolo_occ, nuevoOcc);
    assert.equal(n.broker.orden_id, 'orden-1');
    assert.equal(n.costo_base_ajustado, 313.8);                 // 320 − 4.03 − (4.15 − 1.98)
    assert.ok(guardadas.includes(n) && guardadas.includes(doc));
});

test('rolar: si costaría dinero (débito) → 422, salvo permitir_debito', async () => {
    const doc = real();
    Posicion.findById = async () => doc;
    alpaca.obtenerCadena = async () => ({
        snapshots: {
            [OCC_ACTUAL]: { latestQuote: { bp: 5.0, ap: 5.2 } },
            [occ('PUT', NUEVO_VENCE, 320)]: { latestQuote: { bp: 3.9, ap: 4.1 }, greeks: { delta: -0.3 } },
        },
    });
    await assert.rejects(wheel.rolar(String(doc._id)), (e) => e.output.statusCode === 422 && /débito/.test(e.message));
    assert.equal(enviadas.length, 0);
    await wheel.rolar(String(doc._id), { permitir_debito: true });
    assert.equal(enviadas[0].limit_price, '1.10');               // positivo = débito
});

test('rolar (simulada): una call con strike menor al costo base → 422; con strike válido crea la nueva', async () => {
    const call = nueva({ tipo_operacion: 'COVERED_CALL', strike: 335, prima_cobrada: 2 });
    mongoCon([
        nueva({ estado: 'ASIGNADA' }),
        nueva({ tipo_operacion: 'ACCIONES', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 330 }),
        call,
    ]);
    Posicion.findById = async () => call;
    // costo base = 330 − 4.15 − 2 = 323.85
    await assert.rejects(
        wheel.rolar(String(call._id), { strike: 320, fecha_vencimiento: iso(NUEVO_VENCE), prima_nueva: 3, precio_recompra: 1 }),
        (e) => e.output.statusCode === 422,
    );
    const r = await wheel.rolar(String(call._id), { strike: 340, fecha_vencimiento: iso(NUEVO_VENCE), prima_nueva: 2.5, precio_recompra: 1 });
    assert.equal(call.estado, 'RECOMPRADA');
    assert.equal(r.nueva_posicion.strike, 340);
    assert.equal(r.credito_neto, 150);
});

// ---------- Detectar asignación / expiración ----------

test('detectar: OPASN del put → ASIGNAR; GET no cambia nada y POST aplica /avanzar', async () => {
    const put = real();
    const call = real({ tipo_operacion: 'COVERED_CALL', strike: 350, simbolo_occ: occ('CALL', VENCE, 350), ciclo_id: 'C2' });
    mongoCon([put, call]);
    alpaca.obtenerActividades = async () => [
        { activity_type: 'OPASN', symbol: OCC_ACTUAL, date: iso(VENCE), qty: '1' },
    ];

    const vista = await wheel.detectarEventos({ aplicar: false });
    assert.equal(vista.eventos.length, 1);
    assert.equal(vista.eventos[0].accion, 'ASIGNAR');
    assert.equal(vista.sin_evento.length, 1);                     // la call no tiene eventos
    assert.equal(put.estado, 'ABIERTA');

    Posicion.findById = () => ({ session: async () => put });
    const aplicado = await wheel.detectarEventos({ aplicar: true });
    assert.equal(aplicado.eventos[0].aplicado, true);
    assert.equal(put.estado, 'ASIGNADA');
});

test('detectar: OPEXP de una call → EXPIRAR', async () => {
    const call = real({ tipo_operacion: 'COVERED_CALL', strike: 350, simbolo_occ: occ('CALL', VENCE, 350) });
    mongoCon([call]);
    alpaca.obtenerActividades = async () => [{ activity_type: 'OPEXP', symbol: occ('CALL', VENCE, 350), date: iso(VENCE) }];
    const r = await wheel.detectarEventos();
    assert.equal(r.eventos[0].accion, 'EXPIRAR');
});

// ---------- P/L y costo base con recompras ----------

test('resumen: put 1.42 recomprado a 0.70 → realizado 72 y costo de recompra 70', async () => {
    mongoCon([nueva({ estado: 'RECOMPRADA', prima_cobrada: 1.42, prima_recompra: 0.7 })]);
    const r = await wheel.resumenCiclo('C1');
    assert.equal(r.pl_realizado_estimado, 72);
    assert.equal(r.costos_recompra, 70);
    assert.equal(r.primas_totales_cobradas, 142);
});

test('costo base: put rolado (2.00 → recompra 1.00) y el nuevo put 320 @1.50 asignado → 320 − 1.50 − 1.00 = 317.5', async () => {
    mongoCon([
        nueva({ estado: 'RECOMPRADA', prima_cobrada: 2, prima_recompra: 1 }),
        nueva({ estado: 'ASIGNADA', strike: 320, prima_cobrada: 1.5 }),
        nueva({ tipo_operacion: 'ACCIONES', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 320 }),
    ]);
    const r = await wheel.resumenCiclo('C1');
    assert.equal(r.costo_base_ajustado, 317.5);
});

test('en vivo: con 51.8% de la prima ganada sugiere cerrar (regla del 50%)', async () => {
    mongoCon([real({ prima_cobrada: 4.15 })]);
    alpaca.obtenerCadena = async () => ({ snapshots: { [OCC_ACTUAL]: { latestQuote: { bp: 1.9, ap: 2.1 } } } });
    const r = await wheel.estadoEnVivo('C1');
    const d = r.detalles[0];
    assert.equal(d.ganancia_capturada_pct, 51.81);               // (4.15 − 2.00) / 4.15
    assert.match(d.sugerencia, /cerrar/);
});

// ---------- Arreglos: costo base de las ACCIONES con put rolado y redondeo de primas_totales ----------

test('asignar un put que viene de un rol: las ACCIONES guardan costo base 313.85 (antes 316)', async () => {
    const viejo = nueva({ estado: 'RECOMPRADA', prima_cobrada: 4.15, prima_recompra: 2 });
    const put = nueva({ strike: 320, prima_cobrada: 4 });
    mongoCon([viejo, put]);
    Posicion.findById = () => ({ session: async () => put });
    const r = await wheel.avanzar(String(put._id), { accion: 'ASIGNAR' });
    assert.equal(r.nueva_posicion.costo_base_ajustado, 313.85);   // 320 − 4 − (4.15 − 2)
});

test('crear: primas_totales sale redondeado (4.15 × 100 = 415, no 415.00000000000006)', async () => {
    const doc = await wheel.crear({ ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 330, fecha_vencimiento: VENCE, prima_cobrada: 4.15, simulacion: true });
    assert.equal(doc.primas_totales, 415);
});
