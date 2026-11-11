// Limpia de MongoDB las posiciones de prueba de The Wheel (las que /estrategias/wheel/sincronizar muestra en
// "solo_en_api"). NUNCA toca un ciclo que tenga alguna orden en Alpaca.
//
// Uso (desde la raíz del proyecto, con el .env configurado):
//   npm run limpiar:wheel                         → SOLO MUESTRA qué borraría (no borra nada)
//   npm run limpiar:wheel -- --confirmar          → borra lo que mostró
//   npm run limpiar:wheel -- --excluir=ID1,ID2    → no toca esos ciclo_id (ej. pruebas de un compañero)
//   npm run limpiar:wheel -- --ticker=AAPL        → solo pruebas de ese ticker
import mongoose from 'mongoose';
import config from '../src/config/config.js';
import Posicion from '../src/api/v1/models/Posicion.js';
import { elegirPruebasParaBorrar } from '../src/api/v1/utils/limpiezaWheel.js';

const argumento = (nombre) => {
    const a = process.argv.find((x) => x.startsWith(`--${nombre}=`));
    return a ? a.slice(nombre.length + 3) : null;
};

const main = async () => {
    const confirmar = process.argv.includes('--confirmar');
    const excluir = (argumento('excluir') ?? '').split(',').filter(Boolean);
    const ticker = argumento('ticker');

    await mongoose.connect(config.CONNECTION_STRING, { dbName: config.DATABASE, serverSelectionTimeoutMS: 15000 });
    console.log(`Conectado a la base "${mongoose.connection.name}".`);

    const posiciones = await Posicion.find({}).lean();
    const plan = elegirPruebasParaBorrar(posiciones, { excluir, ticker });

    console.log(`\nSe conservan ${plan.conservar.length} grupo(s). Con orden en Alpaca (reales):`);
    for (const g of plan.conservar.filter((x) => x.motivo.startsWith('Tiene una orden'))) {
        console.log(`  ✔ ciclo ${g.ciclo_id} · ${g.tickers.join(',')} · ${g.posiciones} posición(es) · ${g.estados.join(',')}`);
    }

    console.log(`\nA borrar: ${plan.borrar.length} grupo(s), ${plan.total_posiciones_a_borrar} posición(es):`);
    for (const g of plan.borrar) {
        console.log(`  ✘ ${g.ciclo_id ? `ciclo ${g.ciclo_id}` : `sin ciclo (${g.ids[0]})`} · ${g.tickers.join(',')} · `
            + `${g.posiciones} posición(es) · ${g.estados.join(',')}`);
    }

    if (!confirmar) {
        console.log('\nNo se borró nada. Revisa la lista y, si está bien, corre otra vez con --confirmar.');
        console.log('Para dejar fuera un ciclo (por ejemplo, de un compañero): --excluir=ciclo_id1,ciclo_id2');
        return;
    }

    const ids = plan.borrar.flatMap((g) => g.ids);
    const { deletedCount } = await Posicion.deleteMany({ _id: { $in: ids }, 'broker.orden_id': { $in: [null] } });
    console.log(`\nListo: se borraron ${deletedCount} posición(es).`);
};

main()
    .catch((error) => {
        console.error('No se pudo completar la limpieza:', error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());