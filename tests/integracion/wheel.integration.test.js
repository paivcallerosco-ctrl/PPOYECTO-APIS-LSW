// Pruebas de INTEGRACIÓN de The Wheel: el ciclo completo por HTTP contra el servidor real y MongoDB.
// Es el mismo recorrido que se probó a mano en Swagger: put → rol → asignación → call → recompra → call → ejercicio.
// Todo es SIMULADO (simulacion: true): no se manda nada a Alpaca. Al final se borra el ciclo creado.
// Requisito: "npm run dev" corriendo y JWT_SECRET en el .env. Correr con: npm run test:integracion
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pedir, listoParaGuardar, enDias } from './ayuda.js';

const W = '/estrategias/wheel';
let ciclo = null;

after(async () => {
    if (ciclo) await pedir(`${W}/ciclos/${ciclo}`, { method: 'DELETE' });
});

test('Wheel /analizar: tipo inválido → 400; put AAPL 330 @4.15 → capital 33000 y breakeven 325.85 (sin token)', async () => {
    const malo = await pedir(`${W}/analizar`, { method: 'POST', body: { tipo_operacion: 'INVALIDA' }, sinToken: true });
    assert.equal(malo.status, 400);
    const r = await pedir(`${W}/analizar`, {
        method: 'POST',
        sinToken: true,
        body: { ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 330, fecha_vencimiento: enDias(35), prima_cobrada: 4.15, contratos: 1, precio_subyacente: 345, volatilidad: 0.3, tasa_libre_riesgo: 0.05 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.analisis.capital_asegurado, 33000);
    assert.equal(r.json.data.analisis.punto_equilibrio, 325.85);
});

test('Wheel: crear sin token → 401', async () => {
    const r = await pedir(W, { method: 'POST', body: { ticker: 'AAPL' }, sinToken: true });
    assert.equal(r.status, 401);
});

test('Wheel: ciclo completo simulado (put → rol → asignar → call → cerrar → call → ejercer) con P/L 2565', async (t) => {
    if (!(await listoParaGuardar(t))) return;
    const crear = (body) => pedir(W, { method: 'POST', body: { ticker: 'AAPL', contratos: 1, simulacion: true, ...body } });

    // 1. Put 330 @4.15
    const put = await crear({ tipo_operacion: 'CASH_SECURED_PUT', strike: 330, fecha_vencimiento: enDias(36), prima_cobrada: 4.15 });
    assert.equal(put.status, 201, put.texto);
    ciclo = put.json.data.ciclo_id;
    const put1 = put.json.data._id;
    assert.equal(put.json.data.primas_totales, 415);

    // 2. Rol inválido (strike más alto) → 422; rol válido a 320 @4 recomprando a 2 → crédito 200
    assert.equal((await pedir(`${W}/${put1}/rolar`, { method: 'POST', body: { strike: 340, fecha_vencimiento: enDias(64), prima_nueva: 4, precio_recompra: 2 } })).status, 422);
    const rol = await pedir(`${W}/${put1}/rolar`, { method: 'POST', body: { strike: 320, fecha_vencimiento: enDias(64), prima_nueva: 4, precio_recompra: 2 } });
    assert.equal(rol.status, 200, rol.texto);
    assert.equal(rol.json.data.credito_neto, 200);
    const put2 = rol.json.data.nueva_posicion._id;

    // 3. El put viejo ya no se puede asignar (409); el nuevo sí → ACCIONES con costo base 313.85
    assert.equal((await pedir(`${W}/${put1}/avanzar`, { method: 'PUT', body: { accion: 'ASIGNAR' } })).status, 409);
    const asig = await pedir(`${W}/${put2}/avanzar`, { method: 'PUT', body: { accion: 'ASIGNAR' } });
    assert.equal(asig.status, 200, asig.texto);
    assert.equal(asig.json.data.nueva_posicion.costo_base_ajustado, 313.85);

    // 4. Call abajo del costo base → 400; call 330 @3 → recomprada a 1 (ganancia 200)
    const callBaja = await crear({ tipo_operacion: 'COVERED_CALL', strike: 300, fecha_vencimiento: enDias(64), prima_cobrada: 3, ciclo_id: ciclo });
    assert.equal(callBaja.status, 400);
    const call1 = await crear({ tipo_operacion: 'COVERED_CALL', strike: 330, fecha_vencimiento: enDias(64), prima_cobrada: 3, ciclo_id: ciclo });
    assert.equal(call1.status, 201, call1.texto);
    const cerrar = await pedir(`${W}/${call1.json.data._id}/cerrar`, { method: 'POST', body: { precio_limite: 1 } });
    assert.equal(cerrar.json.data.estado, 'RECOMPRADA');
    assert.equal(cerrar.json.data.ganancia_realizada, 200);

    // 5. Call 335 @2.50 → ejercida: el ciclo se completa
    const call2 = await crear({ tipo_operacion: 'COVERED_CALL', strike: 335, fecha_vencimiento: enDias(99), prima_cobrada: 2.5, ciclo_id: ciclo });
    assert.equal(call2.status, 201, call2.texto);
    assert.equal((await pedir(`${W}/${call2.json.data._id}/avanzar`, { method: 'PUT', body: { accion: 'EJERCER' } })).status, 200);

    // 6. Resumen final
    const res = await pedir(`${W}/ciclos/${ciclo}/resumen`);
    assert.equal(res.status, 200);
    const d = res.json.data;
    assert.equal(d.estado_general, 'COMPLETADO');
    assert.equal(d.primas_totales_cobradas, 1365);
    assert.equal(d.primas_realizadas, 1065);
    assert.equal(d.costos_recompra, 300);
    assert.equal(d.pl_acciones_realizado, 1500);
    assert.equal(d.pl_realizado_estimado, 2565);
    assert.equal(d.costo_base_ajustado, 309.35);
    assert.equal(d.historial.length, 5);
});

test('Wheel: borrar el ciclo de prueba → 200 con 5 posiciones eliminadas', async (t) => {
    if (!ciclo) { t.skip('No se creó el ciclo (la prueba anterior se saltó o falló).'); return; }
    const r = await pedir(`${W}/ciclos/${ciclo}`, { method: 'DELETE' });
    assert.equal(r.status, 200, r.texto);
    assert.equal(r.json.data.eliminadas, 5);
    ciclo = null;
});
