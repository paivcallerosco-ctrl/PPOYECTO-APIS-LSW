// =====================================================================================================
// ARCHIVO: models/Iv.js  →  COLECCIÓN resultados_iv
// QUÉ: guarda cada cálculo de volatilidad implícita: los datos de entrada, el resultado de Newton-Raphson con cada intento y la comparación con el modelo Binomial.
// POR QUÉ: para mostrar cómo se llegó a la IV (iteraciones) y poder revisarlo después.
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

const resultadoIVSchema = new mongoose.Schema(
    {
        ticker: { type: String, uppercase: true, trim: true },
        entradas: {
            tipo               : { type: String, enum: ['CALL', 'PUT'], required: true },
            precio_subyacente  : Number,
            strike             : Number,
            anios_a_vencimiento: Number,
            tasa_libre_riesgo  : Number,
            dividendos         : Number,
            precio_mercado     : Number,
        },
        newton_raphson: {
            iv            : Number,
            iv_porcentaje : Number,
            iteraciones   : Number,
            convergio     : Boolean,
            historial     : [{ iteracion: Number, sigma: Number, error: Number, _id: false }],
        },
        comparacion_binomial: {
            pasos                      : Number,
            estilo                     : String,
            precio_black_scholes_con_iv: Number,
            precio_binomial_con_iv     : Number,
            diferencia_precio          : Number,
            iv_binomial                : Number,
            diferencia_iv              : Number,
        },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model(
    'resultado_iv', 
    resultadoIVSchema, 
    'resultados_iv');
