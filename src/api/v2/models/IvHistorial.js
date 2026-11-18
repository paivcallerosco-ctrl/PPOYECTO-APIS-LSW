// =====================================================================================================
// ARCHIVO: models/IvHistorial.js  →  COLECCIÓN iv_historial
// QUÉ: la IV en el dinero de cada empresa, un registro por día.
// POR QUÉ: el IV Rank (dónde está la IV de hoy entre la mínima y la máxima del año) necesita historia; se empieza a calcular con 20 días guardados.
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

// IV en el dinero de cada empresa, una por día (sirve para calcular el IV Rank cuando hay suficiente historia).
const ivHistorialSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true },
        fecha: { type: String, required: true }, // AAAA-MM-DD (un registro por día)
        iv: { type: Number, required: true }, // decimal
        vencimiento: { type: String, default: null },
        contratos: { type: Number, default: null },
    },
    { timestamps: true, versionKey: false }
);
// Índice único (ticker + fecha): no se puede guardar dos veces el mismo día de la misma empresa.
ivHistorialSchema.index({ ticker: 1, fecha: 1 }, { unique: true });

export default mongoose.model('iv_historial', ivHistorialSchema, 'iv_historial');
