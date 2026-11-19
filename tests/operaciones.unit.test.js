// Pruebas de GET /opciones/operaciones (services/operaciones.service.js) y del contrato no estándar en la actividad,
// sin red: las respuestas de Alpaca se reemplazan con stubs. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as datos from '../src/api/v2/services/brokers/alpaca.datos.js';
import {
    analizarAcciones, analizarContrato, ventanaSesion, obtenerOperaciones, limpiarCacheOperaciones, BLOQUE_OPCION, MAX_CONTRATOS,
} from '../src/api/v2/services/operaciones.service.js';
import { calcularActividad } from '../src/api/v2/services/actividadOpciones.service.js';

const esBoom = (status) => (e) => e.isBoom && e.output.statusCode === status;
beforeEach(() => limpiarCacheOperaciones());

test('acciones: odd lots por tamaño < 100 o condición "I", y bloques de 10,000+', () => {
    const r = analizarAcciones([
        { s: 100, c: ['@'] }, { s: 40, c: ['@', 'I'] }, { s: 3, c: ['@', 'I'] }, { s: 250, c: ['@'] }, { s: 12000, c: ['@'] },
    ]);
    assert.equal(r.operaciones, 5);
    assert.equal(r.odd_lots, 2);
    assert.equal(r.pct_operaciones_odd, 40);
    assert.equal(r.pct_acciones_odd, Math.round((43 / 12393) * 1000) / 10);
    assert.equal(r.bloques, 1);
    assert.equal(r.mayor, 12000);
});

test('contrato: bloque = una sola operación de 100+ contratos; sweep = 3+ bolsas en el mismo segundo', () => {
    const r = analizarContrato([
        { t: '2026-11-19T15:00:01.10Z', s: 150, x: 'A' },
        { t: '2026-11-19T15:00:01.20Z', s: 20, x: 'B' },
        { t: '2026-11-19T15:00:01.90Z', s: 30, x: 'C' }, // 3 bolsas en el segundo 15:00:01 → sweep
        { t: '2026-11-19T15:10:00.00Z', s: 5, x: 'A' },
        { t: '2026-11-19T15:10:00.50Z', s: 5, x: 'A' }, // misma bolsa: no es sweep
    ]);
    assert.equal(BLOQUE_OPCION, 100);
    assert.deepEqual({ op: r.operaciones, c: r.contratos, mayor: r.mayor, b: r.bloques, s: r.sweeps }, { op: 5, c: 210, mayor: 150, b: 1, s: 1 });
    assert.deepEqual(r.razones_detalle.map((x) => x.fuente), ['EQUIPO', 'ESTANDAR']);
    assert.match(r.razones_detalle[0].texto, /bloque: una operación de 100\+ contratos \(la mayor, 150\)/);
    assert.match(r.razones_detalle[1].texto, /sweep: 1 vez la orden/);
    assert.match(analizarContrato([{ t: 'a', s: 1, x: 'A' }, { t: 'a', s: 1, x: 'B' }, { t: 'a', s: 1, x: 'C' }, { t: 'b', s: 1, x: 'A' }, { t: 'b', s: 1, x: 'B' }, { t: 'b', s: 1, x: 'C' }]).razones_detalle[0].texto, /sweep: 2 veces/);
    assert.deepEqual(analizarContrato([]).razones_detalle, []);
});

test('ventana de la sesión: 9:30 NY a ahora − 15 min; fin de semana usa el viernes', () => {
    // jueves 19 nov 2026, 13:00 NY (EST = UTC−5) → 18:00 UTC
    assert.deepEqual(ventanaSesion(new Date('2026-11-19T18:00:00Z')), { fecha: '2026-11-19', inicio: '2026-11-19T14:30:00.000Z', fin: '2026-11-19T17:45:00.000Z' });
    // después del cierre: termina a las 16:00 NY
    assert.equal(ventanaSesion(new Date('2026-11-19T23:00:00Z')).fin, '2026-11-19T21:00:00.000Z');
    // domingo → viernes 20 nov
    assert.equal(ventanaSesion(new Date('2026-11-22T16:00:00Z')).fecha, '2026-11-20');
    // antes de abrir (8:00 NY) → día hábil anterior
    assert.equal(ventanaSesion(new Date('2026-11-19T13:00:00Z')).fecha, '2026-11-18');
});

test('obtenerOperaciones: valida, pide solo los contratos marcados y usa caché', async (t) => {
    let llamadas = 0;
    t.mock.method(datos, 'obtenerTradesAccion', async () => { llamadas++; return { trades: [{ s: 50, c: ['@', 'I'] }, { s: 100, c: ['@'] }], completo: true }; });
    t.mock.method(datos, 'obtenerTradesOpciones', async (simbolos) => Object.fromEntries(simbolos.map((s) => [s, [{ t: '2026-11-19T15:00:00Z', s: 120, x: 'A' }]])));
    const ahora = new Date('2026-11-19T18:00:00Z');
    const r = await obtenerOperaciones({ ticker: 'tsla', contratos: 'TSLA261218C00400000' }, ahora);
    assert.equal(r.accion.pct_operaciones_odd, 50);
    assert.equal(r.contratos.TSLA261218C00400000.bloques, 1);
    assert.match(r.nota, /15 min de retraso/);
    await obtenerOperaciones({ ticker: 'TSLA', contratos: 'TSLA261218C00400000' }, ahora);
    assert.equal(llamadas, 1, 'la segunda vez sale de la caché');
    await assert.rejects(obtenerOperaciones({}), esBoom(400));
    await assert.rejects(obtenerOperaciones({ ticker: 'TSLA', contratos: 'XYZ' }), esBoom(400));
    await assert.rejects(obtenerOperaciones({ ticker: 'TSLA', contratos: 'AAPL261218C00200000' }), esBoom(400));
    const muchos = Array.from({ length: MAX_CONTRATOS + 1 }, (_, i) => `TSLA261218C00${String(300 + i).padStart(3, '0')}000`).join(',');
    await assert.rejects(obtenerOperaciones({ ticker: 'TSLA', contratos: muchos }), esBoom(400));
});

test('actividad: contrato no estándar (no entrega 100 acciones) como razón con fuente OCC', () => {
    const r = calcularActividad([
        { occ: 'A', tipo: 'CALL', strike: 100, fecha_vencimiento: '2027-01-15', volumen: 500, open_interest: 100, prima: 1, tamano: 150 },
        { occ: 'B', tipo: 'PUT', strike: 90, fecha_vencimiento: '2027-01-15', volumen: 500, open_interest: 100, prima: 1, tamano: 100 },
    ], '2026-11-19');
    const a = r.inusuales.find((c) => c.occ === 'A');
    const b = r.inusuales.find((c) => c.occ === 'B');
    const ns = a.razones_detalle.find((x) => x.texto.startsWith('contrato no estándar'));
    assert.equal(ns.texto, 'contrato no estándar: entrega 150 acciones por contrato (no 100)');
    assert.equal(ns.fuente, 'ESTANDAR');
    assert.ok(!b.razones.some((x) => x.startsWith('contrato no estándar')));
});
