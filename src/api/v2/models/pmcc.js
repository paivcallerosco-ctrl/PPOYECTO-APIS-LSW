// =====================================================================================================
// ARCHIVO: models/pmcc.js  →  COLECCIÓN pmccs
// QUÉ: cada PMCC: la LEAPS comprada y la call corta vendida, el análisis, los rolls y la orden.
// POR QUÉ: para seguir la posición, rolar el corto cada mes y saber cuánto llevas pagado (debito_acumulado).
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

const numero = { type: Number };

// griegasSchema = delta, gamma, theta, vega y rho (se reusa en piernas y en el análisis).
const griegasSchema = {
    delta: numero,
    gamma: numero,
    theta: numero,
    vega : numero,
    rho  : numero,
};

const piernaSchema = new mongoose.Schema({
    accion           : { type: String, enum: ['COMPRA', 'VENTA'], required: true },
    tipo             : { type: String, enum: ['CALL'], required: true }, // PMCC solo usa CALLs
    strike           : { type: Number, required: true, min: 0 },
    cantidad         : { type: Number, required: true, min: 1 },
    fecha_vencimiento: { type: Date },
    T                : numero,
    volatilidad      : numero,
    prima            : { type: Number, min: 0 },
    prima_origen     : { type: String, enum: ['MERCADO', 'MODELO'], default: 'MODELO' },
    prima_modelo     : numero,
    simbolo_occ      : { type: String, uppercase: true, trim: true },
    griegas          : griegasSchema,
});

const cortoRolSchema = new mongoose.Schema({
    strike           : { type: Number, min: 0 },
    fecha_vencimiento: { type: Date },
    prima            : { type: Number, min: 0 },
    prima_recompra   : { type: Number, min: 0 },
    // Datos del corto nuevo que se copian a la pierna VENTA cuando la orden del rol se llena
    simbolo_occ      : { type: String, uppercase: true, trim: true },
    volatilidad      : numero,
}, { _id: false });

// rollSchema = un "rol": recomprar la call corta vieja y vender una nueva más adelante.
const rollSchema = new mongoose.Schema({
    fecha           : { type: Date, default: Date.now },
    // PENDIENTE = orden enviada, la PMCC todavía tiene el corto viejo · APLICADO = se llenó y la pierna VENTA ya es
    // el corto nuevo · CANCELADO = Alpaca la canceló, rechazó o expiró y la PMCC se quedó como estaba.
    // Los rolls guardados antes de este campo se aplicaban al enviar la orden: por eso el valor por defecto es APLICADO.
    estado          : { type: String, enum: ['PENDIENTE', 'APLICADO', 'CANCELADO'], default: 'APLICADO' },
    corto_anterior  : { type: cortoRolSchema },
    corto_nuevo     : { type: cortoRolSchema },
    debito_acumulado: numero,
    precio_limite   : numero, // neto mandado a Alpaca (negativo = crédito)
    precio_subyacente: numero,      // precio con el que se eligió el corto nuevo (se usa al recalcular el análisis)
    orden_id        : String,
    client_order_id : String,
    estado_orden    : String,
    precio_ejecucion: numero,
    actualizado_en  : Date,
    aplicado_en     : Date,
}, { _id: false });

const pmccSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true },
        estado: {
        type: String,
        enum: ['BORRADOR', 'ENVIADA', 'PARCIAL', 'ABIERTA', 'CERRADA', 'EXPIRADA', 'CANCELADA', 'RECHAZADA'],
        default: 'BORRADOR',
    },
        mercado: {
            precio_subyacente: { type: Number, required: true, min: 0 },
            // T_leaps y T_short = años al vencimiento de la LEAPS y de la call corta.
            T_leaps: { type: Number, required: true, min: 0 },
            T_short: { type: Number, required: true, min: 0 },
            tasa_libre_riesgo: { type: Number, required: true },
            volatilidad: { type: Number, required: true, min: 0 },
            dividendos: { type: Number, default: 0 },
        },
        piernas: [piernaSchema],
        rolls: { type: [rollSchema], default: [] },
        analisis: {
            debito_neto: numero,
            max_ganancia: numero,
            max_perdida: numero,
            precio_max_ganancia: numero,
            breakevens: [Number],
            // ancho_strikes = strike corto − strike largo; margen_ancho_debito = ancho − débito (si es negativo, la ganancia
            // máxima nunca cubre lo pagado).
            ancho_strikes: numero,
            margen_ancho_debito: numero,
            griegas_netas: griegasSchema,
            por_contrato: {
                debito_neto: numero,
                max_ganancia: numero,
                max_perdida: numero,
            },
        },
        broker: {
            nombre: { type: String, default: 'ALPACA' },
            orden_id: String,
            estado_orden: String,
            precio_ejecucion: numero,
            cantidad_ejecutada: numero,   // NUEVO
            actualizada_en: Date,         // NUEVO
            enviada_en: Date,
            client_order_id: String,      // id fijo que se manda a Alpaca: no acepta dos órdenes con el mismo
            // Candado mientras se manda una orden (ordenSegura.service.js): evita dos órdenes por doble clic
            enviando: Boolean,
            enviando_desde: Date,
        },
        estrategia_id: { type: String },
        cadena_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cadenas_opciones' },
        usuario_id: { type: String },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('pmccs', pmccSchema, 'pmccs');