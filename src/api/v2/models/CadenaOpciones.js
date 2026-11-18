// =====================================================================================================
// ARCHIVO: models/CadenaOpciones.js  →  COLECCIÓN cadenas_opciones
// QUÉ: guarda una foto de la cadena de opciones de una acción (todos sus contratos con bid, ask, delta, IV).
// POR QUÉ: el Wheel y otras estrategias eligen strikes de aquí; así se puede repetir el análisis con los mismos datos.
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

// Cadena de opciones de un subyacente (base para elegir strikes de The Wheel)
const cadenaOpcionesSchema = new mongoose.Schema(
    {
        // activo_subyacente = la acción: ticker (ej. AAPL), nombre y precio cuando se consultó.
        activo_subyacente: {
            ticker       : { type: String, required: true, uppercase: true, trim: true },
            nombre       : { type: String, required: true },
            precio_actual: { type: Number, required: true, min: 0 },
        },
        fecha_consulta: { type: Date, required: true },
        fuente        : { type: String, default: 'MANUAL' }, // de dónde salió la cadena

        // contratos = lista de opciones: CALL o PUT, strike, vencimiento, bid/ask (precio de venta/compra), prima,
        // delta (entre −1 y 1; el Wheel busca ~0.30), volumen e iv. _id: false = no le pone id a cada contrato.
        contratos: [
            {
                tipo             : { type: String, enum: ['CALL', 'PUT'], required: true },
                strike           : { type: Number, required: true, min: 0 },
                fecha_vencimiento: { type: Date, required: true },
                bid              : { type: Number, min: 0 },
                ask              : { type: Number, min: 0 },
                prima            : { type: Number, min: 0 },
                delta            : { type: Number, min: -1, max: 1 }, // para escoger el strike (~0.30)
                volumen          : { type: Number, min: 0 },
                iv               : { type: Number, min: 0 },
                _id: false,
            }
        ]
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model(
    'cadenas_opciones',
    cadenaOpcionesSchema,
    'cadenas_opciones'
);
