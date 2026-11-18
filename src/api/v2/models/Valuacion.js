// =====================================================================================================
// ARCHIVO: models/Valuacion.js  →  COLECCIÓN valuaciones
// QUÉ: cada valuación de una opción con el motor de quant/valuar.js: entradas, precio Black-Scholes, precio Binomial, su diferencia y las griegas.
// POR QUÉ: para comparar los dos modelos y guardar el historial de cálculos.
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

// Resultado de una valuación hecha por el motor F0
const valuacionSchema = new mongoose.Schema(
    {
        ticker: { type: String, uppercase: true, trim: true },
        tipo  : { type: String, enum: ['CALL', 'PUT'], required: true },

        entradas: {
            precio_subyacente  : { type: Number, required: true, min: 0 },
            strike             : { type: Number, required: true, min: 0 },
            anios_a_vencimiento: { type: Number, required: true, min: 0 },
            fecha_vencimiento  : { type: Date },
            tasa_libre_riesgo  : { type: Number, required: true },
            volatilidad        : { type: Number, required: true, min: 0 },
            dividendos         : { type: Number, default: 0 },
            // pasos_binomial = 200 escalones del árbol [Equipo]; americana = si se puede ejercer antes del vencimiento.
            pasos_binomial     : { type: Number, default: 200 },
            americana          : { type: Boolean, default: false },
        },

        resultados: {
            precio_black_scholes: { type: Number },
            precio_binomial     : { type: Number },
            diferencia          : { type: Number }, // binomial - black-scholes
            delta: { type: Number },
            gamma: { type: Number },
            theta: { type: Number }, // por día
            vega : { type: Number }, // por 1% de volatilidad
            rho  : { type: Number }, // por 1% de tasa
        },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('valuaciones', valuacionSchema, 'valuaciones');
