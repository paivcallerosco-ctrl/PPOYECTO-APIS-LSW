import mongoose from 'mongoose';
import config from './config';

// Si MongoDB no responde, cada consulta espera como máximo 4 s (antes 10 s) y regresa un 503 claro.
// Así la PWA no se queda "Cargando..." esperando a la base.
mongoose.set('bufferTimeoutMS', 4000);

const REINTENTO_MS = 15000;
// Con "node --test" no se reintenta: las pruebas cierran la conexión al terminar
const enPruebas = Boolean(process.env.NODE_TEST_CONTEXT);

const conectar = async () => {
    try {
        const db = await mongoose.connect(config.CONNECTION_STRING, {
            //useNewUrlParser: true,
            //useUnifiedTopology: true,
            dbName: config.DATABASE
        });
        console.log('Database is connected to: ', db.connection.name);
    } catch (error) {
        console.log('Error: ', error);
        const dns = /querySrv|ENOTFOUND|EBADRESP|ETIMEOUT|ECONNREFUSED/.test(String(error?.code || error?.message));
        console.log(`MongoDB no conectó${dns ? ' (falla de DNS o de internet: prueba DNS 8.8.8.8 / 1.1.1.1)' : ''}. Se reintenta en ${REINTENTO_MS / 1000} s; la API sigue funcionando sin la base.`);
        if (!enPruebas) setTimeout(conectar, REINTENTO_MS).unref();
    }
};

conectar();
