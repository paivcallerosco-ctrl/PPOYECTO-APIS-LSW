
require('./setup.cjs');

const mongoose = require('mongoose');

const Posicion = require('../src/api/v1/models/Posicion.js').default;
const { conectarDB } = require('../src/config/database.config.js');

const verificarLimpieza = async () => {
    try {
        await conectarDB({ pruebas: true });

        const registros = await Posicion.find({});

        console.log('Registros encontrados:', registros.length);
        console.log(registros);

    } catch (error) {
        console.error('Error al verificar la limpieza:', error);
        process.exitCode = 1;

    } finally {
        await mongoose.disconnect();
    }
};

verificarLimpieza();
