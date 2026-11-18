// =====================================================================================================
// ARCHIVO: models/Cobertura.js  →  COLECCIÓN coberturas (PROTECTIVE PUT Y COLLAR)
// QUÉ: guarda coberturas sobre acciones que ya tienes, con su análisis y su orden en el broker.
// POR QUÉ: para seguir cada cobertura desde que se analiza (BORRADOR) hasta que se llena (ABIERTA) o se cancela.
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

// Coberturas sobre acciones que ya tienes: Protective Put (compras un put) y Collar (compras un put y vendes una call).
// Ciclo: BORRADOR (guardada con su análisis) → ENVIADA (orden en Alpaca) → ABIERTA (se llenó) | CANCELADA (no se llenó).
// numero = atajo para no repetir { type: Number } en cada campo.
const numero = { type: Number };

// piernaSchema = una opción de la cobertura (comprar put, vender call) con su símbolo OCC, precios, delta e IV.
const piernaSchema = new mongoose.Schema({
    accion     : { type: String, enum: ['COMPRA', 'VENTA'], required: true },
    tipo       : { type: String, enum: ['PUT', 'CALL'], required: true },
    strike     : { type: Number, required: true, min: 0 },
    simbolo_occ: { type: String, uppercase: true, trim: true },
    bid        : numero,
    ask        : numero,
    prima      : numero, // mid de la cadena cuando se analizó
    delta      : numero,
    iv         : numero,
}, { _id: false });

const coberturaSchema = new mongoose.Schema(
    {
        ticker           : { type: String, required: true, uppercase: true, trim: true },
        tipo             : { type: String, enum: ['PROTECTIVE_PUT', 'COLLAR'], required: true },
        estado           : { type: String, enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CANCELADA'], default: 'BORRADOR' },
        // cantidad_acciones mínimo 100 porque 1 contrato cubre 100 acciones; contratos = acciones / 100.
        cantidad_acciones: { type: Number, required: true, min: 100 },
        contratos        : { type: Number, required: true, min: 1 },
        fecha_vencimiento: { type: Date, required: true },
        precio_subyacente: { type: Number, min: 0 }, // spot cuando se analizó
        precio_compra    : { type: Number, min: 0 }, // a cuánto compraste las acciones (por defecto, el spot)
        piernas          : [piernaSchema],
        analisis: {
            costo_neto_por_accion: numero, // positivo = pagas; negativo = te pagan (collar con crédito)
            costo_neto_total     : numero,
            piso                 : numero, // strike del put: abajo de aquí ya no pierdes más
            techo                : numero, // strike de la call (solo collar): arriba de aquí ya no ganas más
            perdida_maxima       : numero,
            ganancia_maxima      : numero, // null = ilimitada (protective put)
            breakeven            : numero,
            caida_hasta_piso_pct : numero,
            costo_pct            : numero,
        },
        // broker = datos de la orden en el broker (id, estado, precio límite y de ejecución, fechas).
        broker: {
            nombre          : String,
            orden_id        : String,
            client_order_id : String,
            estado_orden    : String,
            precio_limite   : numero,
            precio_ejecucion: numero,
            enviada_en      : Date,
            actualizada_en  : Date,
            // Candado mientras se manda una orden (ordenSegura.service.js): evita dos órdenes por doble clic
            enviando        : Boolean,
            enviando_desde  : Date,
        },
        usuario_id: String,
        fecha_cierre: Date,
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('coberturas', coberturaSchema, 'coberturas');
