// Prueba de contrato (lado PROVEEDOR) con Pact.
// Toma el pacto generado por wheel.consumer.pact.test.js (./pacts) y lo verifica contra
// el servidor REAL del proyecto: confirma que /estrategias/wheel/analizar sigue
// devolviendo exactamente lo que la PWA (consumidor) espera.
//
// Requisito antes de correrla: "npm run dev" debe estar corriendo en
// http://localhost:3020, y haber corrido antes "npm run pact:consumer" (o
// "npm run test:contrato", que hace los dos pasos en orden) para que exista el
// archivo del pacto.
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { Verifier } from '@pact-foundation/pact';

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
            await fetch(`${url}/api/v1/health`); // cualquier respuesta (200 o 503) significa que ya está arriba
            return;
        } catch {
            await dormir(1000);
        }
    }
    throw new Error(`El servidor no respondió en ${url} después de ${maxMs / 1000} s. ¿Está corriendo "npm run dev"?`);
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
    };

    await new Verifier(opts).verifyProvider();
});