// Da de alta en MongoDB (colección "underlyings") las empresas que el screener evalúa en los modos
// "Por estrategia" y "Libre". Solo AGREGA las que falten (por ticker); no cambia ni borra las que ya existen.
// Nombre y sector son datos públicos de cada empresa.
//
// Uso (desde la raíz del proyecto, con el .env configurado):
//   npm run sembrar:empresas
//   npm run sembrar:empresas -- --quitar      → borra SOLO las que este script dio de alta (marcadas con origen)
import mongoose from 'mongoose';
import config from '../src/config/config.js';

const EMPRESAS = [
    { ticker: 'AAPL', nombre: 'Apple Inc.', sector: 'TECH' },
    { ticker: 'MSFT', nombre: 'Microsoft Corporation', sector: 'TECH' },
    { ticker: 'NVDA', nombre: 'NVIDIA Corporation', sector: 'TECH' },
    { ticker: 'AMD', nombre: 'Advanced Micro Devices, Inc.', sector: 'TECH' },
    { ticker: 'GOOGL', nombre: 'Alphabet Inc.', sector: 'COMUNICACION' },
    { ticker: 'META', nombre: 'Meta Platforms, Inc.', sector: 'COMUNICACION' },
    { ticker: 'AMZN', nombre: 'Amazon.com, Inc.', sector: 'CONSUMO' },
    { ticker: 'TSLA', nombre: 'Tesla, Inc.', sector: 'CONSUMO' },
    { ticker: 'WMT', nombre: 'Walmart Inc.', sector: 'CONSUMO_BASICO' },
    { ticker: 'JPM', nombre: 'JPMorgan Chase & Co.', sector: 'FINANCIERO' },
];
const ORIGEN = 'sembrar-empresas';

const main = async () => {
    if (!config.CONNECTION_STRING) throw new Error('Falta CONNECTION_STRING en el .env.');
    await mongoose.connect(config.CONNECTION_STRING, { dbName: config.DATABASE, serverSelectionTimeoutMS: 15000 });
    const col = mongoose.connection.collection('underlyings');
    if (process.argv.includes('--quitar')) {
        const r = await col.deleteMany({ origen: ORIGEN });
        console.log(`Se quitaron ${r.deletedCount} empresas dadas de alta por este script.`);
        return;
    }
    let nuevas = 0;
    for (const e of EMPRESAS) {
        const ahora = new Date();
        const r = await col.updateOne(
            { ticker: e.ticker },
            { $setOnInsert: { ...e, activo: true, origen: ORIGEN, createdAt: ahora, updatedAt: ahora } },
            { upsert: true }
        );
        if (r.upsertedCount) nuevas++;
        console.log(`${e.ticker.padEnd(6)} ${r.upsertedCount ? 'agregada' : 'ya existía (sin cambios)'}`);
    }
    console.log(`Listo: ${nuevas} empresas nuevas.`);
};

main()
    .catch((e) => { console.error('No se pudo sembrar:', e.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
