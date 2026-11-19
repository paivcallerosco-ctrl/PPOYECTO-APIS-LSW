
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { getGlobalDispatcher } from 'undici';

import app from '../../src/app.js';
import config from '../../src/config/config.js';
import { conectarDB } from '../../src/config/database.config.js';

import RatioSpread from '../../src/api/v1/models/ratioSpread.js';
import { construirOCC } from '../../src/api/v1/utils/occ.js';

// ---------- Configuración ----------

let server;
let baseURL;
let posicionId;

const obtenerEndpoint = () =>
    `${baseURL}${config.API_URL}/estrategias/ratio-spread`;

const fechaVencimiento = '2027-12-17';

const crearDatosPosicion = () => ({
    ticker: 'AAPL',
    variante: 'RATIO',
    tipo: 'CALL',
    k1: 100,
    k2: 110,
    ratio: {
        corto: 1,
        largo: 2
    },
    mercado: {
        precio_subyacente: 105,
        T: 0.5,
        tasa_libre_riesgo: 0.05,
        volatilidad: 0.25,
        dividendos: 0
    }
});


const crearPosicionParaSistema = async ({ simbolosOCC = true } = {}) => {
    const response = await fetch(obtenerEndpoint(), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(crearDatosPosicion())
    });

    const body = await response.json();

    assert.equal(response.status, 201);

    const id = String(body.data._id);
    const posicion = await RatioSpread.findById(id);

    assert.ok(posicion);

    if (simbolosOCC) {
        posicion.piernas.forEach(pierna => {
            pierna.fecha_vencimiento = '2027-12-17';

            pierna.simbolo_occ = construirOCC({
                ticker: posicion.ticker,
                fecha_vencimiento: '2027-12-17',
                tipo: pierna.tipo,
                strike: pierna.strike
            });
        });

        await posicion.save();
    }

    return id;
};


// ---------- Preparación ----------

test.before(async () => {
    await conectarDB({ pruebas: true });

    server = http.createServer(app);

    await new Promise((resolve, reject) => {
        server.once('error', reject);

        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            baseURL = `http://127.0.0.1:${address.port}`;
            resolve();
        });
    });
});

// ---------- Limpieza ----------

test.after(async () => {
    if (posicionId) {
        await RatioSpread.deleteOne({ _id: posicionId });
    }

    if (server?.listening) {
        const cierreServidor = new Promise((resolve, reject) => {
            server.close(error => {
                if (error) reject(error);
                else resolve();
            });

            server.closeAllConnections();
        });

        await cierreServidor;
    }

    await mongoose.disconnect();
    await getGlobalDispatcher().close();
});

// ---------- Prueba de sistema ----------


// TEST 2: Intentar ejecutar una posición sin símbolos OCC

test(
    'Ratio Spread: rechaza ejecutar una posición sin símbolos OCC',
    async () => {
        let id;

        try {
            id = await crearPosicionParaSistema({
                simbolosOCC: false
            });

            const response = await fetch(
                `${obtenerEndpoint()}/${id}/ejecutar`,
                { method: 'POST' }
            );

            const body = await response.json();

            assert.equal(response.status, 400);

            assert.match(
                body.message,
                /no tiene símbolo OCC/
            );

            const posicion = await RatioSpread.findById(id);

            assert.equal(posicion.estado, 'BORRADOR');

        } finally {
            if (id) {
                await RatioSpread.deleteOne({ _id: id });
            }
        }
    }
);


// TEST 3: Consultar seguimiento sin orden enviada

test(
    'Ratio Spread: rechaza consultar seguimiento sin una orden enviada',
    async () => {
        let id;

        try {
            id = await crearPosicionParaSistema();

            const response = await fetch(
                `${obtenerEndpoint()}/${id}/seguimiento`
            );

            const body = await response.json();

            assert.equal(response.status, 400);

            assert.match(
                body.message,
                /no tiene una orden enviada/
            );

            const posicion = await RatioSpread.findById(id);

            assert.equal(posicion.estado, 'BORRADOR');

        } finally {
            if (id) {
                await RatioSpread.deleteOne({ _id: id });
            }
        }
    }
);


// TEST 4: Simular rechazo de Alpaca

test(
    'Ratio Spread: conserva BORRADOR cuando Alpaca rechaza la orden',
    async () => {
        const fetchOriginal = globalThis.fetch;
        let id;

        try {
            id = await crearPosicionParaSistema();

            const urlAlpaca = config.ALPACA_TRADING_URL
                .replace(/\/+$/, '');

            // Simular rechazo del broker.
            globalThis.fetch = async (input, options = {}) => {
                const url = typeof input === 'string'
                    ? input
                    : input.url;

                if (
                    url.startsWith(`${urlAlpaca}/orders`) &&
                    options.method === 'POST'
                ) {
                    return new Response(
                        JSON.stringify({
                            message: 'insufficient buying power'
                        }),
                        {
                            status: 422,
                            headers: {
                                'Content-Type': 'application/json'
                            }
                        }
                    );
                }

                return fetchOriginal(input, options);
            };

            const response = await fetch(
                `${obtenerEndpoint()}/${id}/ejecutar`,
                { method: 'POST' }
            );

            const body = await response.json();

            // El adaptador transforma el rechazo HTTP del broker en 502.
            assert.equal(response.status, 502);

            assert.match(
                body.message,
                /insufficient buying power/
            );

            const posicion = await RatioSpread.findById(id);

            assert.equal(posicion.estado, 'BORRADOR');

        } finally {
            globalThis.fetch = fetchOriginal;

            if (id) {
                await RatioSpread.deleteOne({ _id: id });
            }
        }
    }
);



test(
    'Ratio Spread: completa el ciclo de creación, envío, seguimiento y ejecución de una orden',
    async () => {
        const fetchOriginal = globalThis.fetch;

        let estadoOrdenSimulado = 'accepted';
        let payloadEnviado;

        try {
            // 1. Interceptar exclusivamente las peticiones a Alpaca.
            // Las peticiones HTTP hacia nuestra API siguen funcionando normalmente.

            const urlAlpaca = config.ALPACA_TRADING_URL.replace(/\/+$/, '');

            globalThis.fetch = async (input, options = {}) => {
                const url = typeof input === 'string' ? input : input.url;

                if (url.startsWith(`${urlAlpaca}/orders`)) {
                    if (options.method === 'POST') {
                        payloadEnviado = JSON.parse(options.body);

                        return new Response(
                            JSON.stringify({
                                id: 'order-system-001',
                                status: 'accepted',
                                symbol: null
                            }),
                            {
                                status: 200,
                                headers: {
                                    'Content-Type': 'application/json'
                                }
                            }
                        );
                    }

                    if (url.endsWith('/orders/order-system-001')) {
                        return new Response(
                            JSON.stringify({
                                id: 'order-system-001',
                                status: estadoOrdenSimulado,
                                filled_avg_price:
                                    estadoOrdenSimulado === 'filled'
                                        ? '2.45'
                                        : null
                            }),
                            {
                                status: 200,
                                headers: {
                                    'Content-Type': 'application/json'
                                }
                            }
                        );
                    }
                }

                return fetchOriginal(input, options);
            };

            // 2. Crear posición mediante la API.

            const respuestaCreacion = await fetch(obtenerEndpoint(), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(crearDatosPosicion())
            });

            const creada = await respuestaCreacion.json();

            assert.equal(respuestaCreacion.status, 201);
            assert.ok(creada.data?._id);

            posicionId = String(creada.data._id);

            // 3. Preparar símbolos OCC para las dos patas.

            const posicion = await RatioSpread.findById(posicionId);

            assert.ok(posicion);
            assert.equal(posicion.estado, 'BORRADOR');
            assert.equal(posicion.piernas.length, 2);

            posicion.piernas.forEach(pierna => {
                pierna.fecha_vencimiento = fechaVencimiento;

                pierna.simbolo_occ = construirOCC({
                    ticker: posicion.ticker,
                    fecha_vencimiento: fechaVencimiento,
                    tipo: pierna.tipo,
                    strike: pierna.strike
                });
            });

            await posicion.save();

            // 4. Ejecutar la posición mediante la API.

            const respuestaEjecucion = await fetch(
                `${obtenerEndpoint()}/${posicionId}/ejecutar`,
                { method: 'POST' }
            );

            const ejecucion = await respuestaEjecucion.json();

            assert.equal(respuestaEjecucion.status, 200);
            assert.equal(ejecucion.data.estado, 'ENVIADA');
            assert.equal(
                ejecucion.data.orden_id,
                'order-system-001'
            );

            // Comprobar que se envió una orden multi-leg.

            assert.equal(payloadEnviado.order_class, 'mleg');
            assert.equal(payloadEnviado.type, 'market');
            assert.equal(payloadEnviado.legs.length, 2);

            // 5. Consultar seguimiento mientras la orden está pendiente.

            const respuestaPendiente = await fetch(
                `${obtenerEndpoint()}/${posicionId}/seguimiento`
            );

            const pendiente = await respuestaPendiente.json();

            assert.equal(respuestaPendiente.status, 200);
            assert.equal(pendiente.data.llenado, false);
            assert.equal(pendiente.data.estado, 'ENVIADA');

            // 6. Simular que Alpaca ejecuta la orden.

            estadoOrdenSimulado = 'filled';

            const respuestaLlenado = await fetch(
                `${obtenerEndpoint()}/${posicionId}/seguimiento`
            );

            const llenado = await respuestaLlenado.json();

            assert.equal(respuestaLlenado.status, 200);
            assert.equal(llenado.data.llenado, true);
            assert.equal(llenado.data.estado, 'ABIERTA');
            assert.equal(llenado.data.precio_ejecucion, 2.45);

            // 7. Comprobar que los cambios quedaron guardados en MongoDB.

            const posicionFinal = await RatioSpread.findById(posicionId);

            assert.equal(posicionFinal.estado, 'ABIERTA');
            assert.equal(posicionFinal.broker.estado_orden, 'FILLED');
            assert.equal(posicionFinal.broker.precio_ejecucion, 2.45);
            assert.equal(posicionFinal.seguimiento.length, 1);

        } finally {
            // Restaurar fetch original.
            globalThis.fetch = fetchOriginal;
        }
    }
);
