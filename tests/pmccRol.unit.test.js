// Pruebas unitarias del rol del PMCC (pmcc.service.js → rolar y seguimiento).
// Revisan que la PMCC NO cambie cuando se envía la orden del rol, sino hasta que Alpaca la reporta llena.
// No usan MongoDB ni Alpaca: el documento vive en memoria (save no escribe) y el broker es un stub.
// Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import PMCC from '../src/api/v2/models/pmcc.js';
import { construirOCC } from '../src/api/v2/utils/occ.js';
import * as mercado from '../src/api/v2/utils/mercado.js';
import { rolar, seguimiento, precioLimiteRol } from '../src/api/v2/services/pmcc.service.js';

// Las pruebas se pueden correr a cualquier hora: el horario del mercado se fija como ABIERTO
// (la prueba de "mercado cerrado" lo cambia y lo regresa).
const abiertoOriginal = mercado.estadoMercado;
mercado.estadoMercado = () => ({ abierto: true, motivo: null });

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
    usar(doc);
    prepararBroker();

    const r = await rolar(ID, {});

    assert.equal(r.estado_rol, 'PENDIENTE');
    assert.equal(r.orden_id, 'rol-1');
    // límite = mitad entre el medio (1.10 − 3.10 = −2.00) y el natural (1.20 − 3.00 = −1.80) = −1.90
    assert.equal(r.debito_acumulado, 98.15);              // 100.05 + (−1.90)
    assert.equal(enviadas[0].limit_price, '-1.90');        // crédito del rol
    assert.equal(r.precio_limite, -1.9);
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
    assert.equal(doc.analisis.debito_neto, 98.15);          // débito acumulado con el límite del rol (−1.90)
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
    assert.equal(doc.analisis.debito_neto, 98.15);          // débito acumulado con el límite del rol (−1.90)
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

// ---------- Elección del nuevo corto (corrección del error "ancho 75 vs débito acumulado 85.61") ----------
// Cadena de la ventana del rol armada a mano: [{ fecha, strike, bid, ask, delta }]
const cadenaNuevos = (contratos, registro) => {
    alpaca.obtenerSpot = async () => ({ AAPL: 343.9 });
    alpaca.obtenerCadena = async (_t, opciones) => {
        if (opciones.vencimiento) {
            return { snapshots: { [OCC_VIEJO]: { latestQuote: { bp: 1.0, ap: 1.2 }, greeks: { delta: 0.12 } } } };
        }
        if (registro) registro.push(opciones);
        return {
            snapshots: Object.fromEntries(contratos.map((c) => [
                occ(c.fecha, c.strike),
                { latestQuote: { bp: c.bid, ap: c.ask }, greeks: { delta: c.delta }, impliedVolatility: 0.28 },
            ])),
        };
    };
    enviadas.length = 0;
    alpaca.enviarOrden = async (orden) => { enviadas.push(orden); return { id: `rol-${enviadas.length}`, status: 'accepted' }; };
};

test('rolar: si el candidato con delta más cercana a 0.30 no cumple ancho > débito, escoge el siguiente que sí', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    // 360 (delta 0.30, 3.00/3.20): límite −1.90 → débito 98.15, ancho 95 → NO cumple
    // 370 (delta 0.25, 1.90/2.10): límite = mitad entre −0.90 y −0.70 = −0.80 → débito 99.25, ancho 105 → SÍ cumple
    cadenaNuevos([
        { fecha: VENC_NUEVO, strike: 360, bid: 3.0, ask: 3.2, delta: 0.30 },
        { fecha: VENC_NUEVO, strike: 370, bid: 1.9, ask: 2.1, delta: 0.25 },
    ]);

    const r = await rolar(ID, {});

    assert.equal(r.corto_nuevo.strike, 370);
    assert.equal(r.corto_nuevo.simbolo_occ, occ(VENC_NUEVO, 370));
    assert.equal(r.debito_acumulado, 99.25);
    assert.equal(enviadas.length, 1);
    assert.equal(enviadas[0].limit_price, '-0.80');          // cobra 0.80 (el medio era 0.90)
});

test('rolar: la nueva corta vence DESPUÉS de la actual (no vuelve a escoger su mismo vencimiento)', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    const pedidas = [];
    // El 380 del MISMO vencimiento que la corta actual tiene la delta perfecta, pero no es un rol: se ignora
    cadenaNuevos([
        { fecha: VENC_VIEJO, strike: 380, bid: 3.0, ask: 3.2, delta: 0.30 },
        { fecha: VENC_NUEVO, strike: 375, bid: 2.4, ask: 2.6, delta: 0.20 },
    ], pedidas);

    const r = await rolar(ID, {});

    assert.equal(r.corto_nuevo.strike, 375);
    assert.equal(r.corto_nuevo.simbolo_occ, occ(VENC_NUEVO, 375));
    // La ventana que se le pide al broker empieza después del vencimiento actual
    assert.ok(pedidas[0].vencimiento_desde > VENC_VIEJO, `ventana desde ${pedidas[0].vencimiento_desde}`);
});

test('rolar: si ningún candidato cumple ancho > débito, responde 422 con el strike mínimo y NO manda orden', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    // Solo 360: débito 100.05 − 1.90 = 98.15 → se necesitaría un strike mayor a 265 + 98.15 = 363.15
    cadenaNuevos([{ fecha: VENC_NUEVO, strike: 360, bid: 3.0, ask: 3.2, delta: 0.30 }]);

    await assert.rejects(rolar(ID, {}), (e) =>
        e.output.statusCode === 422 && /ninguno de los 1 candidatos/.test(e.message) && /mayor a 363\.15/.test(e.message));
    assert.equal(enviadas.length, 0);
    assert.equal(doc.rolls?.length ?? 0, 0);
});

// ---------- Precio límite del rol (para que la orden sí se llene) ----------
test('precioLimiteRol: mitad entre el precio medio y el natural', () => {
    // actual 0.80/1.00 (mid 0.90), nuevo 2.30/2.50 (mid 2.40): medio −1.50, natural −1.30 → −1.40
    assert.equal(precioLimiteRol({ bid: 0.8, ask: 1.0 }, { bid: 2.3, ask: 2.5 }), -1.4);
    // Sin spread, medio = natural
    assert.equal(precioLimiteRol({ bid: 1, ask: 1 }, { bid: 3, ask: 3 }), -2);
});

test('rolar con precio_limite en el body: manda ese precio y calcula el débito con él', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    cadenaNuevos([{ fecha: VENC_NUEVO, strike: 380, bid: 3.0, ask: 3.2, delta: 0.30 }]);

    const r = await rolar(ID, { precio_limite: -1.2 });

    assert.equal(enviadas[0].limit_price, '-1.20');
    assert.equal(r.precio_limite, -1.2);
    assert.equal(r.debito_acumulado, 98.85);              // 100.05 − 1.20
    assert.equal(doc.rolls[0].precio_limite, -1.2);
});

test('rolar con precio_limite que no es número → 400 y no manda orden', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    cadenaNuevos([{ fecha: VENC_NUEVO, strike: 380, bid: 3.0, ask: 3.2, delta: 0.30 }]);

    await assert.rejects(rolar(ID, { precio_limite: 'barato' }), (e) => e.output.statusCode === 400);
    assert.equal(enviadas.length, 0);
});

// ---------- Mercado cerrado: avisar antes de buscar contratos ----------
test('rolar con el mercado cerrado → 409 claro, sin pedir cadenas ni mandar orden', async () => {
    const doc = nuevaPMCC();
    usar(doc);
    let cadenasPedidas = 0;
    cadenaNuevos([{ fecha: VENC_NUEVO, strike: 380, bid: 3.0, ask: 3.2, delta: 0.30 }]);
    const cadenaReal = alpaca.obtenerCadena;
    alpaca.obtenerCadena = async (...args) => { cadenasPedidas++; return cadenaReal(...args); };
    mercado.estadoMercado = () => ({ abierto: false, motivo: 'ya cerró (cierra a las 16:00 de Nueva York)' });
    try {
        await assert.rejects(rolar(ID, {}), (e) =>
            e.output.statusCode === 409 && /mercado está cerrado/.test(e.message) && /No se buscó ningún contrato/.test(e.message));
        assert.equal(cadenasPedidas, 0);
        assert.equal(enviadas.length, 0);
        assert.equal(doc.rolls?.length ?? 0, 0);
    } finally {
        mercado.estadoMercado = () => ({ abierto: true, motivo: null });
    }
});

test('horario NYSE: abierto, fin de semana, antes de abrir, festivo y cierre temprano', () => {
    // Las horas van en UTC; Nueva York en noviembre es UTC−5
    assert.equal(abiertoOriginal(new Date('2026-11-20T15:00:00Z')).abierto, true);              // vie 10:00 NY
    assert.match(abiertoOriginal(new Date('2026-11-20T21:30:00Z')).motivo, /ya cerró/);          // vie 16:30 NY
    assert.match(abiertoOriginal(new Date('2026-11-21T16:00:00Z')).motivo, /fin de semana/);     // sábado
    assert.match(abiertoOriginal(new Date('2026-11-23T14:00:00Z')).motivo, /todavía no abre/);   // lun 9:00 NY
    assert.equal(abiertoOriginal(new Date('2026-11-23T14:30:00Z')).abierto, true);              // lun 9:30 NY
    assert.match(abiertoOriginal(new Date('2026-11-26T16:00:00Z')).motivo, /festivo/);           // Thanksgiving
    assert.equal(abiertoOriginal(new Date('2026-11-27T17:30:00Z')).abierto, true);              // vie 12:30 NY
    assert.match(abiertoOriginal(new Date('2026-11-27T18:30:00Z')).motivo, /cierra temprano/);   // vie 13:30 NY
    // Horario de verano (julio, UTC−4): 9:30 NY = 13:30 UTC
    assert.equal(abiertoOriginal(new Date('2026-07-15T13:30:00Z')).abierto, true);
});
