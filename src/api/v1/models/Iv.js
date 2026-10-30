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
