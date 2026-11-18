// =====================================================================================================
// ARCHIVO: models/usuario.js  →  COLECCIÓN usuarios (cuando se usa Mongo en lugar de Supabase)
// QUÉ: nombre, email (único, en minúsculas) y contraseña.
// POR QUÉ: el login funciona con Supabase o con Mongo (header x-database); la contraseña se guarda cifrada con bcrypt en el service, nunca en texto.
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

const usuarioSchema = new mongoose.Schema(
    {
        nombre: { type: String, required: true, trim: true },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        password: { type: String, required: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('usuarios', usuarioSchema, 'usuarios');