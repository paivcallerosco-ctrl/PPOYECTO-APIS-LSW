// Pruebas de contrato (lado PROVEEDOR) de Ratio Spread y Gamma Scalping: verifican contra el servidor REAL los pactos
// que genera estrategias.consumer.pact.test.js. Solo usan /analizar: no necesitan MongoDB, Alpaca ni token.
// Requisito: "npm run dev" corriendo y haber corrido "npm run pact:consumer" (o "npm run test:contrato").
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { Verifier } from '@pact-foundation/pact';

const URL = 'http://localhost:3020';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Igual que los otros proveedores: nodemon reinicia el servidor cuando cambia un .json del pacto
const esperarServidor = async (maxMs = 90_000) => {
    await dormir(3000);
    const limite = Date.now() + maxMs;
    while (Date.now() < limite) {
        try { await fetch(`${URL}/api/v2/health`); return; } catch { await dormir(1000); }
    }
    throw new Error(`El servidor no respondió en ${URL}. ¿Está corriendo "npm run dev"?`);
};

for (const proveedor of ['balines-api-ratio', 'balines-api-gamma']) {
    test(`Contrato: ${proveedor} cumple el pacto generado por la PWA`, async () => {
        const archivo = path.resolve(process.cwd(), 'pacts', `pwa-balines-${proveedor}.json`);
        if (!fs.existsSync(archivo)) throw new Error(`No existe ${archivo}. Corre primero "npm run pact:consumer".`);
        await esperarServidor();
        await new Verifier({ provider: proveedor, providerBaseUrl: URL, pactUrls: [archivo] }).verifyProvider();
    });
}
