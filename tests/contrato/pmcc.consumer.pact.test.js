// Prueba de contrato (lado CONSUMIDOR) con Pact.
// Simula a la PWA pidiendo un análisis de PMCC y define, por escrito, la forma exacta
// de respuesta que espera. Al correr esta prueba se genera el archivo de "pacto" en
// ./pacts, que luego el lado PROVEEDOR (pmcc.provider.pact.test.js) verifica contra
// el servidor real.
//
// Contiene dos interacciones: el éxito (200) y el error de validación (400).
// No necesita "npm run dev" corriendo: Pact levanta su propio servidor mock.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PactV3, MatchersV3 } from '@pact-foundation/pact';

const { like } = MatchersV3;

const provider = new PactV3({
    consumer: 'pwa-balines',
    provider: 'balines-api-pmcc',
    dir: path.resolve(process.cwd(), 'pacts'),
});

// Fechas relativas a hoy: la API rechaza un corto vencido, así que una fecha fija caduca.
// (El pacto se regenera cada vez que corre esta prueba, con las fechas del día.)
const fechaEnDias = (dias) => new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const requestBody = {
    ticker: 'AAPL',
    precio_subyacente: 343.9,
    k_leaps: 265,
    k_short: 370,
    fecha_leaps: fechaEnDias(400),
    fecha_short: fechaEnDias(35),
    prima_leaps: 102.0,
    prima_short: 1.95,
    volatilidad: 0.3005,
    tasa_libre_riesgo: 0.05,
};

// Mismo caso pero con los strikes invertidos (k_leaps mayor que k_short): la API responde 400.
const requestInvalido = { ...requestBody, k_leaps: 370, k_short: 265 };

const ruta = '/api/v2/estrategias/pmcc/analizar';
const headers = { 'Content-Type': 'application/json' };

test('Contrato: POST /estrategias/pmcc/analizar devuelve la forma que espera la PWA (200 y 400)', async () => {
    provider
        .uponReceiving('una solicitud para analizar una PMCC de AAPL')
        .withRequest({ method: 'POST', path: ruta, headers, body: requestBody })
        .willRespondWith({
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: true,
                fail: false,
                message: like('Análisis PMCC'),
                data: {
                    ticker: 'AAPL',
                    k_leaps: 265,
                    k_short: 370,
                    analisis: {
                        debito_neto: like(100.05),
                        ancho_strikes: like(105),
                        margen_ancho_debito: like(4.95),
                    },
                },
            },
        });

    provider
        .uponReceiving('una solicitud para analizar una PMCC con los strikes invertidos')
        .withRequest({ method: 'POST', path: ruta, headers, body: requestInvalido })
        .willRespondWith({
            status: 400,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: {
                success: false,
                fail: true,
                message: like('k_leaps debe ser menor que k_short.'),
            },
        });

    await provider.executeTest(async (mockserver) => {
        const ok = await fetch(`${mockserver.url}${ruta}`, {
            method: 'POST', headers, body: JSON.stringify(requestBody),
        });
        const bodyOk = await ok.json();

        assert.equal(ok.status, 200);
        assert.equal(bodyOk.success, true);
        assert.equal(bodyOk.fail, false);
        assert.equal(bodyOk.data.ticker, 'AAPL');
        assert.equal(bodyOk.data.analisis.debito_neto, 100.05);

        const error = await fetch(`${mockserver.url}${ruta}`, {
            method: 'POST', headers, body: JSON.stringify(requestInvalido),
        });
        const bodyError = await error.json();

        assert.equal(error.status, 400);
        assert.equal(bodyError.success, false);
        assert.equal(bodyError.fail, true);
        assert.equal(typeof bodyError.message, 'string');
    });
});
