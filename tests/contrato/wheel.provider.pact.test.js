// Prueba de contrato (lado PROVEEDOR) con Pact.
// Toma el pacto generado por wheel.consumer.pact.test.js (./pacts) y lo verifica contra
// el servidor REAL del proyecto: confirma que /estrategias/wheel/analizar sigue
// devolviendo exactamente lo que la PWA (consumidor) espera.
//
// Las interacciones de crear y del resumen necesitan MongoDB y el token: los estados ("given") los prepara este archivo
// por HTTP con un token firmado con el JWT_SECRET del .env, y al final borra el ciclo de prueba (pact-ciclo-wheel).
//
// Requisito antes de correrla: "npm run dev" debe estar corriendo en
// http://localhost:3020, y haber corrido antes "npm run pact:consumer" (o
// "npm run test:contrato", que hace los dos pasos en orden) para que exista el
// archivo del pacto.
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { Verifier } from '@pact-foundation/pact';
import jwt from 'jsonwebtoken';
import config from '../../src/config/config.js';

const pactFile = path.resolve(process.cwd(), 'pacts', 'pwa-balines-balines-api-wheel.json');

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// "npm run dev" usa nodemon, que reinicia el servidor cuando cambia un .json. El consumidor
// acaba de reescribir el archivo del pacto, así que el servidor se está reiniciando (con Babel
// tarda ~30 s). Antes de verificar se espera a que vuelva a responder; así
// "npm run test:contrato" funciona de corrido sin esperar a mano.
const esperarServidor = async (url, maxMs = 90_000) => {
    await dormir(3000); // da tiempo a que nodemon detecte el cambio y apague el servidor
    const limite = Date.now() + maxMs;
    while (Date.now() < limite) {
        try {
            await fetch(`${url}/api/v2/health`); // cualquier respuesta (200 o 503) significa que ya está arriba
            return;
        } catch {
            await dormir(1000);
        }
    }
    throw new Error(`El servidor no respondió en ${url} después de ${maxMs / 1000} s. ¿Está corriendo "npm run dev"?`);
};

const API = 'http://localhost:3020/api/v2';
const CICLO = 'pact-ciclo-wheel';

const token = () => {
    if (!config.JWT_SECRET) {
        throw new Error('Falta JWT_SECRET en el .env: el pacto incluye crear una posición, que pide token.');
    }
    return jwt.sign({ sub: 'pact-proveedor', email: 'pact@pruebas', nombre: 'Pact' }, config.JWT_SECRET, { expiresIn: '10m' });
};
const llamar = async (ruta, method = 'GET', body) => {
    const res = await fetch(`${API}${ruta}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
};
const borrarCiclo = () => llamar(`/estrategias/wheel/ciclos/${CICLO}`, 'DELETE'); // 404 si no existe: está bien
const fechaEnDias = (dias) => new Date(Date.now() + dias * 864e5).toISOString().slice(0, 10);

// Estados que pide el consumidor
const stateHandlers = {
    'no existe el ciclo pact-ciclo-wheel': async () => { await borrarCiclo(); },
    'existe el ciclo pact-ciclo-wheel con un put expirado': async () => {
        await borrarCiclo();
        const put = await llamar('/estrategias/wheel', 'POST', {
            ticker: 'AAPL', tipo_operacion: 'CASH_SECURED_PUT', strike: 330, fecha_vencimiento: fechaEnDias(35),
            prima_cobrada: 4.15, contratos: 1, ciclo_id: CICLO, simulacion: true,
        });
        if (put.status !== 201) throw new Error(`No se pudo preparar el ciclo (${put.status}): ${put.json?.message}`);
        await llamar(`/estrategias/wheel/${put.json.data._id}/avanzar`, 'PUT', { accion: 'EXPIRAR' });
    },
};

test('Contrato: la API de The Wheel cumple el pacto generado por la PWA', async () => {
    if (!fs.existsSync(pactFile)) {
        throw new Error(
            `No existe ${pactFile}. Corre primero "npm run pact:consumer" para generarlo.`
        );
    }

    await esperarServidor('http://localhost:3020');

    const opts = {
        provider: 'balines-api-wheel',
        providerBaseUrl: 'http://localhost:3020',
        pactUrls: [pactFile],
        stateHandlers,
        // El pacto trae "Bearer token-de-ejemplo": aquí se cambia por un token válido del servidor
        requestFilter: (req, _res, next) => {
            if (req.headers.authorization) req.headers.authorization = `Bearer ${token()}`;
            next();
        },
    };

    try {
        await new Verifier(opts).verifyProvider();
    } finally {
        await borrarCiclo();
    }
});
