// =====================================================================================================
// ARCHIVO: models/Underlying.js  →  COLECCIÓN underlyings (EMPRESAS)
// QUÉ: la lista de empresas (acciones subyacentes) que se pueden analizar: ticker, nombre, sector y si está activa.
// POR QUÉ: la pantalla del screener toma de aquí sus empresas; se llena con npm run sembrar:empresas.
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

const underlyingSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true, unique: true },
        nombre: { type: String, required: true, trim: true },
        sector: { type: String, trim: true, default: 'SIN_CLASIFICAR' },
        activo: { type: Boolean, default: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('underlyings', underlyingSchema, 'underlyings');
