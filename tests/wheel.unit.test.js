// Pruebas unitarias de The Wheel: no necesitan el servidor, MongoDB ni Alpaca.
// Mongo y Alpaca se reemplazan por datos fijos (stubs) dentro de cada prueba.
// Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Posicion from '../src/api/v2/models/Posicion.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as wheel from '../src/api/v2/services/wheel.service.js';

const ID = () => String(new mongoose.Types.ObjectId());
const fecha = (dias) => new Date(Date.now() + dias * 24 * 60 * 60 * 1000);

const nueva = (o = {}) => new Posicion({
    ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ABIERTA', strike: 150,
    fecha_vencimiento: fecha(30), prima_cobrada: 1.42, contratos: 1, fecha_apertura: new Date(), ciclo_id: 'C1', ...o,
});

// Posicion.find(...) devuelve algo que se puede usar con await directo, con .sort() o con .session()
const mongoCon = (posiciones) => {
    const resultado = Promise.resolve(posiciones);
    resultado.sort = async () => posiciones;
    resultado.session = async () => posiciones;
    Posicion.find = () => resultado;
};

const originales = { find: Posicion.find, findById: Posicion.findById, save: Posicion.prototype.save };
let enviadas;

beforeEach(() => {
    Posicion.find = originales.find;
    Posicion.findById = originales.findById;
    Posicion.prototype.save = async function () { return this; };
    // Candado de /ejecutar (apartar y liberar la posición): sin MongoDB siempre se puede apartar
    Posicion.findOneAndUpdate = async () => ({});
    Posicion.updateOne = async () => ({});
    enviadas = [];
    alpaca.enviarOrden = async (orden) => { enviadas.push(orden); return { id: 'orden-prueba', status: 'accepted' }; };
    alpaca.obtenerCadena = async () => { throw new Error('sin cotización en la prueba'); };
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '100000' });
    alpaca.obtenerPosiciones = async () => [];
});

// ---------- P/L del ciclo ----------

test('Ciclo completo: put 150 @1.42 asignado + call 155 @2.00 ejercida → P/L realizado 842', async () => {
    mongoCon([
        nueva({ estado: 'ASIGNADA' }),
        nueva({ tipo_operacion: 'ACCIONES', estado: 'CERRADA', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 150 }),
        nueva({ tipo_operacion: 'COVERED_CALL', estado: 'CERRADA', strike: 155, prima_cobrada: 2 }),
    ]);
    const r = await wheel.resumenCiclo('C1');
    assert.equal(r.pl_realizado_estimado, 842);   // 142 + 200 + (155 − 150) × 100
    assert.equal(r.primas_realizadas, 342);
    assert.equal(r.pl_acciones_realizado, 500);
    assert.equal(r.estado_general, 'COMPLETADO');
});

test('Put expirado @2.00 → P/L realizado 200 (antes salía 0)', async () => {
    mongoCon([nueva({ estado: 'EXPIRADA', prima_cobrada: 2 })]);
    const r = await wheel.resumenCiclo('C1');
    assert.equal(r.pl_realizado_estimado, 200);
});

test('En vivo: put 150 @1.42 asignado y la acción en 140 → −858 (la caída no se cuenta dos veces)', async () => {
    mongoCon([
        nueva({ estado: 'ASIGNADA' }),
        nueva({ tipo_operacion: 'ACCIONES', estado: 'ABIERTA', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 150 }),
    ]);
    alpaca.obtenerSpot = async () => ({ AAPL: 140 });
    const r = await wheel.estadoEnVivo('C1');
    assert.equal(r.pl_flotante_total, -858);       // 142 − (150 − 140) × 100
});

test('Costo base con call cobrada: 150 − 1.42 − 2.00 = 146.58', async () => {
    mongoCon([
        nueva({ estado: 'ASIGNADA' }),
        nueva({ tipo_operacion: 'ACCIONES', estado: 'ABIERTA', strike: undefined, fecha_vencimiento: undefined, prima_cobrada: undefined, precio_entrada: 150 }),
        nueva({ tipo_operacion: 'COVERED_CALL', estado: 'ABIERTA', strike: 155, prima_cobrada: 2 }),
    ]);
    const r = await wheel.resumenCiclo('C1');
    assert.equal(r.costo_base_ajustado, 146.58);
});

// ---------- Validaciones ----------

test('analizar: tipo_operacion inválido → 400', () => {
    assert.throws(() => wheel.analizar({ tipo_operacion: 'INVALIDA' }), (e) => e.output.statusCode === 400);
});

test('analizar: volatilidad negativa → 400', () => {
    assert.throws(() => wheel.analizar({
        tipo_operacion: 'CASH_SECURED_PUT', strike: 150, fecha_vencimiento: fecha(30), prima_cobrada: 1,
        precio_subyacente: 155, volatilidad: -0.2,
    }), (e) => e.output.statusCode === 400);
});

test('crear: sin simulacion queda en BORRADOR y la prima es opcional', async () => {
    const doc = await wheel.crear({ ticker: 'aapl', tipo_operacion: 'CASH_SECURED_PUT', strike: 150, fecha_vencimiento: fecha(30) });
    assert.equal(doc.estado, 'BORRADOR');
    assert.equal(doc.prima_cobrada, null);
    assert.equal(doc.ticker, 'AAPL');
});

test('crear: con simulacion queda ABIERTA y la prima es obligatoria', async () => {
    const doc = await wheel.crear({ ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 150, fecha_vencimiento: fecha(30), prima_cobrada: 1.42, simulacion: true });
    assert.equal(doc.estado, 'ABIERTA');
    assert.equal(doc.costo_base_ajustado, 148.58);
    await assert.rejects(
        wheel.crear({ ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 150, fecha_vencimiento: fecha(30), simulacion: true }),
        (e) => e.output.statusCode === 400,
    );
});

test('avanzar: una posición en BORRADOR no se puede ASIGNAR → 409', async () => {
    const doc = nueva({ estado: 'BORRADOR' });
    const sesion = { startTransaction() {}, abortTransaction: async () => {}, commitTransaction: async () => {}, endSession() {} };
    const original = mongoose.startSession;
    mongoose.startSession = async () => sesion;
    Posicion.findById = () => ({ session: async () => doc });
    try {
        await assert.rejects(wheel.avanzar(ID(), { accion: 'ASIGNAR' }), (e) => e.output.statusCode === 409);
    } finally {
        mongoose.startSession = original;
    }
});

// ---------- Ejecutar en Alpaca ----------

test('ejecutar: sin prima toma el MID de la cadena (bid 4.10, ask 4.30 → 4.20)', async () => {
    const doc = nueva({ estado: 'BORRADOR', strike: 330, prima_cobrada: null, fecha_vencimiento: new Date('2026-12-18') });
    Posicion.findById = async () => doc;
    alpaca.obtenerCadena = async () => ({ snapshots: { AAPL261218P00330000: { latestQuote: { bp: 4.1, ap: 4.3 } } } });
    const r = await wheel.ejecutar(ID());
    assert.equal(r.precio_limite, 4.2);
    assert.equal(enviadas[0].limit_price, '4.20');
    assert.equal(doc.estado, 'ENVIADA');
    assert.equal(doc.costo_base_ajustado, 325.8);
});

test('ejecutar: sin prima y sin cotización → 422 y no se manda nada', async () => {
    Posicion.findById = async () => nueva({ estado: 'BORRADOR', prima_cobrada: null });
    await assert.rejects(wheel.ejecutar(ID()), (e) => e.output.statusCode === 422);
    assert.equal(enviadas.length, 0);
});

test('ejecutar: put sin poder de compra suficiente → 422 y no se manda nada', async () => {
    Posicion.findById = async () => nueva({ estado: 'BORRADOR', strike: 400, prima_cobrada: 1 });
    alpaca.obtenerCuenta = async () => ({ options_buying_power: '701.73' });
    await assert.rejects(wheel.ejecutar(ID()), (e) => e.output.statusCode === 422);
    assert.equal(enviadas.length, 0);
});

test('ejecutar: call cubierta sin las 100 acciones en Alpaca → 422', async () => {
    Posicion.findById = async () => nueva({ tipo_operacion: 'COVERED_CALL', estado: 'BORRADOR', strike: 155, prima_cobrada: 2 });
    alpaca.obtenerPosiciones = async () => [{ symbol: 'AAPL', asset_class: 'us_equity', qty: '50', side: 'long' }];
    await assert.rejects(wheel.ejecutar(ID()), (e) => e.output.statusCode === 422);
    assert.equal(enviadas.length, 0);
});

// ---------- Sincronizar ----------

test('sincronizar: la orden real coincide y las pruebas sin orden van a solo_en_api', async () => {
    const occ330 = 'AAPL261218P00330000';
    mongoCon([
        nueva({ strike: 330, fecha_vencimiento: new Date('2026-12-18'), simbolo_occ: occ330, broker: { orden_id: 'real' } }),
        nueva({ strike: 330, fecha_vencimiento: new Date('2026-12-18') }), // duplicado que nunca se mandó
    ]);
    Posicion.distinct = async () => [];
    alpaca.obtenerPosiciones = async () => [{ symbol: occ330, asset_class: 'us_option', qty: '1', side: 'short', avg_entry_price: '4.15', unrealized_pl: '0' }];
    const r = await wheel.sincronizar();
    assert.deepEqual(r.resumen, { coinciden: 1, diferencias: 0, solo_en_alpaca: 0, solo_en_api: 1 });
});
