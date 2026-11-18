// Prueba de contrato (lado CONSUMIDOR) con Pact para The Wheel.
// Simula a la PWA pidiendo el análisis de un put asegurado y define, por escrito, la forma exacta de la respuesta
// que espera. Genera el pacto en ./pacts/pwa-balines-balines-api-wheel.json, que luego verifica el lado
// PROVEEDOR (wheel.provider.pact.test.js) contra el servidor real.
//
// Interacciones: analizar (200 y 400), crear un put con token (201) y el resumen de un ciclo (200).
// No necesita "npm run dev" corriendo: Pact levanta su propio servidor mock.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PactV3, MatchersV3 } from '@pact-foundation/pact';

const { like, string, decimal, regex } = MatchersV3;

const provider = new PactV3({
    consumer: 'pwa-balines',
    provider: 'balines-api-wheel',
    dir: path.resolve(process.cwd(), 'pacts'),
});

// Fecha relativa a hoy: /analizar rechaza un vencimiento pasado, así que una fecha fija caducaría.
const fechaEnDias = (dias) => new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Put AAPL 330 como el de la operación real (prima 4.15), con el precio de la acción en 345
const requestBody = {
    ticker: 'AAPL',
    tipo_operacion: 'CASH_SECURED_PUT',
    strike: 330,
    fecha_vencimiento: fechaEnDias(35),
    prima_cobrada: 4.15,
    contratos: 1,
    precio_subyacente: 345,
    volatilidad: 0.3,
    tasa_libre_riesgo: 0.05,
};

// tipo_operacion inválido: la API responde 400
const requestInvalido = { ...requestBody, tipo_operacion: 'INVALIDA' };

const ruta = '/api/v2/estrategias/wheel/analizar';
const headers = { 'Content-Type': 'application/json' };

test('Contrato: POST /estrategias/wheel/analizar devuelve la forma que espera la PWA (200 y 400)', async () => {
    provider
        .uponReceiving('una solicitud para analizar un put asegurado de AAPL')
        .withRequest({ method: 'POST', path: ruta, headers, body: requestBody })
        .willRespondWith({
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: true,
                fail: false,
                message: like('Análisis de The Wheel calculado.'),
                data: {
                    ticker: 'AAPL',
                    tipo_operacion: 'CASH_SECURED_PUT',
                    strike: 330,
                    precio_subyacente: 345,
                    T: decimal(0.0959),
                    analisis: {
                        griegas: { delta: decimal(-0.2), theta: decimal(-0.1) },
                        capital_asegurado: 33000,          // strike × 100 × contratos
                        ingreso_prima_total: 415,          // prima × 100 × contratos
                        rendimiento_anualizado: decimal(13.1),
                        probabilidad_asignacion: decimal(20.5),
                        punto_equilibrio: 325.85,          // strike − prima
                    },
                },
            },
        });

    provider
        .uponReceiving('una solicitud con un tipo de operación inválido')
        .withRequest({ method: 'POST', path: ruta, headers, body: requestInvalido })
        .willRespondWith({
            status: 400,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: false,
                fail: true,
                message: string('tipo_operacion debe ser CASH_SECURED_PUT o COVERED_CALL.'),
            },
        });

    await provider.executeTest(async (mockserver) => {
        const ok = await fetch(`${mockserver.url}${ruta}`, { method: 'POST', headers, body: JSON.stringify(requestBody) });
        const bodyOk = await ok.json();

        assert.equal(ok.status, 200);
        assert.equal(bodyOk.success, true);
        assert.equal(bodyOk.data.analisis.capital_asegurado, 33000);
        assert.equal(bodyOk.data.analisis.punto_equilibrio, 325.85);

        const error = await fetch(`${mockserver.url}${ruta}`, { method: 'POST', headers, body: JSON.stringify(requestInvalido) });
        const bodyError = await error.json();

        assert.equal(error.status, 400);
        assert.equal(bodyError.success, false);
        assert.equal(typeof bodyError.message, 'string');
    });
});

// ---------- Crear una posición (pide token) y resumen del ciclo ----------
// El token real lo pone el proveedor al verificar (requestFilter): en el pacto solo queda "Bearer <algo>".
// El ciclo usa un id fijo (pact-ciclo-wheel) para que la ruta del resumen sea siempre la misma; el proveedor lo
// prepara antes (estado) y lo borra al final.
const CICLO = 'pact-ciclo-wheel';
const autorizacion = regex('^Bearer .+$', 'Bearer token-de-ejemplo');

test('Contrato: crear un put simulado (201, con token) y el resumen de su ciclo (200)', async () => {
    const proveedor = new PactV3({
        consumer: 'pwa-balines',
        provider: 'balines-api-wheel',
        dir: path.resolve(process.cwd(), 'pacts'),
    });
    const putSimulado = {
        ticker: 'AAPL',
        tipo_operacion: 'CASH_SECURED_PUT',
        strike: 330,
        fecha_vencimiento: fechaEnDias(35),
        prima_cobrada: 4.15,
        contratos: 1,
        ciclo_id: CICLO,
        simulacion: true,
    };

    proveedor
        .given('no existe el ciclo pact-ciclo-wheel')
        .uponReceiving('una solicitud con token para guardar un put simulado')
        .withRequest({
            method: 'POST',
            path: '/api/v2/estrategias/wheel',
            headers: { 'Content-Type': 'application/json', Authorization: autorizacion },
            body: putSimulado,
        })
        .willRespondWith({
            status: 201,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: true,
                fail: false,
                message: like('Posición creada.'),
                data: {
                    _id: like('6af522cf3bfe3d58ea8bd087'),
                    ticker: 'AAPL',
                    tipo_operacion: 'CASH_SECURED_PUT',
                    estado: 'ABIERTA',
                    strike: 330,
                    prima_cobrada: 4.15,
                    ciclo_id: CICLO,
                    primas_totales: 415,
                    costo_base_ajustado: 325.85,
                },
            },
        });

    proveedor
        .given('existe el ciclo pact-ciclo-wheel con un put expirado')
        .uponReceiving('una solicitud del resumen de un ciclo terminado')
        .withRequest({ method: 'GET', path: `/api/v2/estrategias/wheel/ciclos/${CICLO}/resumen` })
        .willRespondWith({
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: true,
                fail: false,
                message: like('Resumen del ciclo.'),
                data: {
                    ciclo_id: CICLO,
                    estado_general: 'COMPLETADO',
                    primas_totales_cobradas: 415,
                    primas_realizadas: 415,
                    costos_recompra: 0,
                    pl_acciones_realizado: 0,
                    pl_realizado_estimado: 415,
                    historial: [like({ tipo_operacion: 'CASH_SECURED_PUT', estado: 'EXPIRADA' })],
                    calculado_en: like('2026-11-12T00:00:00.000Z'),
                },
            },
        });

    await proveedor.executeTest(async (mock) => {
        const creada = await fetch(`${mock.url}/api/v2/estrategias/wheel`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-de-ejemplo' },
            body: JSON.stringify(putSimulado),
        });
        assert.equal(creada.status, 201);
        assert.equal((await creada.json()).data.costo_base_ajustado, 325.85);

        const resumen = await fetch(`${mock.url}/api/v2/estrategias/wheel/ciclos/${CICLO}/resumen`);
        const cuerpo = await resumen.json();
        assert.equal(resumen.status, 200);
        assert.equal(cuerpo.data.pl_realizado_estimado, 415);
    });
});
