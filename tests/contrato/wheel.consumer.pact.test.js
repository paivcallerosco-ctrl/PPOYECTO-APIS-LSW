// Prueba de contrato (lado CONSUMIDOR) con Pact para The Wheel.
// Simula a la PWA pidiendo el análisis de un put asegurado y define, por escrito, la forma exacta de la respuesta
// que espera. Genera el pacto en ./pacts/pwa-balines-balines-api-wheel.json, que luego verifica el lado
// PROVEEDOR (wheel.provider.pact.test.js) contra el servidor real.
//
// Dos interacciones: el éxito (200) y el error de validación (400).
// No necesita "npm run dev" corriendo: Pact levanta su propio servidor mock.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PactV3, MatchersV3 } from '@pact-foundation/pact';

const { like, string, decimal } = MatchersV3;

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

const ruta = '/api/v1/estrategias/wheel/analizar';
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