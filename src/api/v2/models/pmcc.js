import mongoose from 'mongoose';

const numero = { type: Number };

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

const rollSchema = new mongoose.Schema({
    fecha           : { type: Date, default: Date.now },
    // PENDIENTE = orden enviada, la PMCC todavía tiene el corto viejo · APLICADO = se llenó y la pierna VENTA ya es
    // el corto nuevo · CANCELADO = Alpaca la canceló, rechazó o expiró y la PMCC se quedó como estaba.
    // Los rolls guardados antes de este campo se aplicaban al enviar la orden: por eso el valor por defecto es APLICADO.
    estado          : { type: String, enum: ['PENDIENTE', 'APLICADO', 'CANCELADO'], default: 'APLICADO' },
    corto_anterior  : { type: cortoRolSchema },
    corto_nuevo     : { type: cortoRolSchema },
    debito_acumulado: numero,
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