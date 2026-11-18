// =====================================================================================================
// ARCHIVO: models/FinancieroCache.js  →  COLECCIÓN financiero_cache
// QUÉ: guarda por 24 horas los datos anuales de la SEC de cada empresa (ventas, deuda, utilidad...).
// POR QUÉ: la SEC limita cuántas veces se le puede preguntar (10 por segundo) y esos datos solo cambian una vez al año.
// CÓMO SE LEE UN MODELO DE MONGOOSE:
//   Schema = el "molde" de cada documento que se guarda en MongoDB (qué campos tiene y de qué tipo).
//   type = tipo de dato (String, Number, Date, Boolean); required = obligatorio; min/max = límites;
//   enum = solo se aceptan esos valores; uppercase = lo pasa a mayúsculas; trim = quita espacios de las orillas;
//   default = valor si no lo mandan; unique = no se puede repetir.
//   timestamps: true = Mongo agrega solo createdAt (creado) y updatedAt (actualizado).
//   versionKey: false = no agrega el campo interno __v.
//   mongoose.model(nombre, schema, colección) = conecta el molde con la colección (la "tabla") de Mongo.
// =====================================================================================================
import mongoose from 'mongoose';

// Caché de 24 h de las series anuales de la SEC por empresa (lo que no depende del precio).
const financieroCacheSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true, unique: true },
        // datos = lo que regresó la SEC (Mixed = cualquier forma); actualizado = cuándo se guardó, para saber si ya pasaron 24 h.
        datos: { type: mongoose.Schema.Types.Mixed, required: true },
        actualizado: { type: Date, required: true },
    },
    { versionKey: false }
);

export default mongoose.model('financiero_cache', financieroCacheSchema, 'financiero_cache');
