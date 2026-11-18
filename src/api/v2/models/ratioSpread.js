// =====================================================================================================
// ARCHIVO: models/ratioSpread.js  →  COLECCIÓN ratio_spreads
// QUÉ: cada Ratio Spread o Backspread: sus 2 piernas, el análisis (breakevens, máximos) y el seguimiento diario.
// POR QUÉ: para comparar el P/L real contra el que se esperaba (seguimiento: pl_real vs pl_previsto).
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

// Posición de Ratio Spread / Backspread (colección ratio_spreads)
const numero = { type: Number };

const griegasSchema = {
    delta: numero,
    gamma: numero,
    theta: numero, // por día
    vega : numero, // por 1% de volatilidad
    rho  : numero, // por 1% de tasa
};

// Cada pata es un subdocumento con _id propio (se edita desde /piernas y /legs)
const piernaSchema = new mongoose.Schema({
    accion           : { type: String, enum: ['COMPRA', 'VENTA'], required: true },
    tipo             : { type: String, enum: ['CALL', 'PUT'], required: true },
    strike           : { type: Number, required: true, min: 0 },
    cantidad         : {
        type: Number,
        required: true,
        // validate = la cantidad tiene que ser número entero (no se puede comprar 1.5 contratos).
        validate: { validator: Number.isInteger, message: 'cantidad debe ser un entero.' },
        min: 1,
    },
    fecha_vencimiento: { type: Date },
    prima            : { type: Number, min: 0 },
    // MERCADO: la prima la dio el usuario (no cambia al recalcular); MODELO: se recalcula con Black-Scholes
    prima_origen     : { type: String, enum: ['MERCADO', 'MODELO'], default: 'MODELO' },
    iv               : { type: Number, min: 0 }, // solo si el usuario fijó una volatilidad propia para la pata
    simbolo_occ      : { type: String, uppercase: true, trim: true },
    griegas          : griegasSchema,
});

const ratioSpreadSchema = new mongoose.Schema(
    {
        ticker     : { type: String, required: true, uppercase: true, trim: true },
        variante   : { type: String, enum: ['RATIO', 'BACKSPREAD'], required: true },
        tipo_opcion: { type: String, enum: ['CALL', 'PUT'], required: true },
        // ratio = cuántas de cada pierna (por defecto 1 corto en K1 y 2 largo en K2).
        ratio: {
            corto: { type: Number, required: true, min: 1 }, // cantidad de la pata K1
            largo: { type: Number, required: true, min: 1 }, // cantidad de la pata K2
        },
        estado: {
            type: String,
            enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'EXPIRADA', 'CANCELADA'],
            default: 'BORRADOR',
        },

        mercado: {
            precio_subyacente: { type: Number, required: true, min: 0 },
            T                : { type: Number, min: 0 },
            fecha_vencimiento: { type: Date },
            tasa_libre_riesgo: { type: Number, required: true },
            volatilidad      : { type: Number, required: true, min: 0 },
            dividendos       : { type: Number, default: 0 },
        },

        piernas: [piernaSchema],

        analisis: {
            credito_neto       : numero,
            breakevens         : [Number],
            max_ganancia       : numero, // null si es ilimitada
            precio_max_ganancia: numero,
            max_perdida        : numero, // null si es ilimitada
            precio_max_perdida : numero,
            ganancia_ilimitada : Boolean,
            perdida_ilimitada  : Boolean,
            pendiente_final    : numero,
            griegas_netas      : griegasSchema,
            por_contrato       : mongoose.Schema.Types.Mixed,
        },

        broker: {
            nombre          : { type: String, default: 'ALPACA' },
            orden_id        : String,
            estado_orden    : String,
            precio_ejecucion: numero,
            enviada_en      : Date,
            client_order_id : String,  // id que se manda a Alpaca: no acepta dos órdenes con el mismo
            intentos        : numero,  // cuántas veces se intentó mandar (para que cada intento lleve otro id)
            // Candado mientras se manda una orden (ordenSegura.service.js): evita dos órdenes por doble clic
            enviando        : Boolean,
            enviando_desde  : Date,
        },
        seguimiento: [
            {
                fecha            : { type: Date, default: Date.now },
                precio_subyacente: numero,
                pl_real          : numero,
                pl_previsto      : numero,
                _id: false,
            },
        ],

        // Referencias (se validan en validarReferencias)
        estrategia_id: { type: String },                                   // UUID en Supabase
        cadena_id    : { type: mongoose.Schema.Types.ObjectId, ref: 'cadenas_opciones' },
        usuario_id   : { type: String },                                   // UUID en Supabase
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('ratio_spreads', ratioSpreadSchema, 'ratio_spreads');
