// Pruebas de contrato (lado CONSUMIDOR) con Pact para Ratio Spread y Gamma Scalping: la PWA pide el análisis y deja
// por escrito la forma de la respuesta que espera (200) y la del error (400). Genera:
//   ./pacts/pwa-balines-balines-api-ratio.json   y   ./pacts/pwa-balines-balines-api-gamma.json
// que verifica estrategias.provider.pact.test.js contra el servidor real.
// No necesita "npm run dev" corriendo: Pact levanta su propio servidor mock.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PactV3, MatchersV3 } from '@pact-foundation/pact';

const { like, string, decimal, number, eachLike } = MatchersV3;
const dir = path.resolve(process.cwd(), 'pacts');
const headers = { 'Content-Type': 'application/json' };
const json = { 'Content-Type': 'application/json; charset=utf-8' };
const mercado = { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.3 };
const errorFormato = (mensaje) => ({ success: false, fail: true, message: string(mensaje) });

test('Contrato Ratio: POST /estrategias/ratio-spread/analizar (200 con crédito y griegas; 400 con strikes invertidos)', async () => {
    const pact = new PactV3({ consumer: 'pwa-balines', provider: 'balines-api-ratio', dir });
    const ruta = '/api/v2/estrategias/ratio-spread/analizar';
    const valido = { ticker: 'AAPL', variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 1, largo: 2 }, mercado };
    const invertido = { ...valido, k1: 120, k2: 100 };

    pact.uponReceiving('un backspread de calls 100/110 1:2')
        .withRequest({ method: 'POST', path: ruta, headers, body: valido })
        .willRespondWith({
            status: 200,
            headers: json,
            body: {
                success: true,
                fail: false,
                message: like('Análisis calculado.'),
                data: {
                    variante: 'BACKSPREAD',
                    tipo_opcion: 'CALL',
                    ratio: { corto: 1, largo: 2 },
                    piernas: eachLike({ accion: string('VENTA'), tipo: 'CALL', strike: number(100), cantidad: like(1), prima: decimal(6.58) }, 2),
                    analisis: {
                        credito_neto: 0.8943,                       // caso de referencia del spec ratio-spread
                        breakevens: eachLike(decimal(100.89)),
                        ganancia_ilimitada: true,
                        griegas_netas: { delta: decimal(0.07), gamma: decimal(0.02), vega: decimal(0.16), theta: decimal(-0.03) },
                    },
                },
            },
        });
    pact.uponReceiving('un ratio de calls con k1 mayor que k2')
        .withRequest({ method: 'POST', path: ruta, headers, body: invertido })
        .willRespondWith({ status: 400, headers: json, body: errorFormato('En calls se requiere k1 < k2.') });

    await pact.executeTest(async (mock) => {
        const ok = await fetch(mock.url + ruta, { method: 'POST', headers, body: JSON.stringify(valido) });
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).data.analisis.credito_neto, 0.8943);
        const malo = await fetch(mock.url + ruta, { method: 'POST', headers, body: JSON.stringify(invertido) });
        assert.equal(malo.status, 400);
    });
});

test('Contrato Gamma: POST /estrategias/gamma-scalping/analizar (200 con cobertura inicial; 400 con cuerpo vacío)', async () => {
    const pact = new PactV3({ consumer: 'pwa-balines', provider: 'balines-api-gamma', dir });
    const ruta = '/api/v2/estrategias/gamma-scalping/analizar';
    const straddle = { ticker: 'AAPL', estructura: 'STRADDLE', strike: 100, cantidad_contratos: 1, mercado };

    pact.uponReceiving('un straddle en el dinero (S = K = 100, σ = 30%, T = 0.25)')
        .withRequest({ method: 'POST', path: ruta, headers, body: straddle })
        .willRespondWith({
            status: 200,
            headers: json,
            body: {
                success: true,
                fail: false,
                message: like('Análisis de Gamma Scalping calculado.'),
                data: {
                    estructura: 'STRADDLE',
                    piernas: eachLike({ accion: 'COMPRA', tipo: string('CALL'), strike: number(100) }, 2),
                    // Caso de referencia del spec gamma-scalping: vender 13 acciones para quedar delta neutral
                    cobertura: { accion: 'VENTA', acciones_requeridas: -13, umbral_delta_acciones: like(10) },
                    perfil_gamma: { gamma_neta: 0.0525, theta_neta_dia: decimal(-0.0649), prima_neta: decimal(11.92) },
                },
            },
        });
    pact.uponReceiving('un análisis de gamma scalping sin cuerpo')
        .withRequest({ method: 'POST', path: ruta, headers, body: {} })
        .willRespondWith({ status: 400, headers: json, body: errorFormato('El cuerpo de la petición está vacío: se necesitan al menos el strike y el mercado.') });

    await pact.executeTest(async (mock) => {
        const ok = await fetch(mock.url + ruta, { method: 'POST', headers, body: JSON.stringify(straddle) });
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).data.cobertura.acciones_requeridas, -13);
        const vacio = await fetch(mock.url + ruta, { method: 'POST', headers, body: '{}' });
        assert.equal(vacio.status, 400);
    });
});
