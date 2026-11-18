// =====================================================================================================
// ARCHIVO: models/Etiqueta.js  →  COLECCIÓN etiquetas ("CATÁLOGO DE CATÁLOGOS")
// QUÉ: pares clave → valor de configuración que se pueden cambiar sin tocar código (ej. sp500_universo).
// POR QUÉ: para que el profe vea configuración en la base de datos; los secretos (llaves) siguen solo en el .env.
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

// Catálogo de configuración NO sensible.
// NUNCA guarda llaves, contraseñas, tokens ni secretos (validado en el servicio).
const etiquetaSchema = new mongoose.Schema(
    {
        clave: { type: String, required: true, unique: true, trim: true },
        // valor = Mixed: puede ser número, texto, lista u objeto (ej. una lista de tickers).
        valor: { type: mongoose.Schema.Types.Mixed, required: true },
        descripcion: { type: String, trim: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('etiquetas', etiquetaSchema, 'etiquetas');
