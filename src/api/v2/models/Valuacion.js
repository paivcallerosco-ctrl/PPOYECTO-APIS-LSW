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
