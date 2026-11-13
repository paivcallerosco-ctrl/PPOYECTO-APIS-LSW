import mongoose from 'mongoose';

// Coberturas sobre acciones que ya tienes: Protective Put (compras un put) y Collar (compras un put y vendes una call).
// Ciclo: BORRADOR (guardada con su análisis) → ENVIADA (orden en Alpaca) → ABIERTA (se llenó) | CANCELADA (no se llenó).
const numero = { type: Number };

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
