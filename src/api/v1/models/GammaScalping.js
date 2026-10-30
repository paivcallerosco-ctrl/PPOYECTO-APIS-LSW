import mongoose from 'mongoose';

const gammaScalpingSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true },
        tipo_opcion: { type: String, enum: ['CALL', 'PUT'], required: true },
        strike: { type: Number, required: true, min: 0 },
        fecha_vencimiento: { type: Date, required: true },
        cantidad_contratos: { type: Number, required: true, min: 1 },
        accion_inicial: { type: String, enum: ['COMPRA', 'VENTA'], required: true },
        
        mercado: {
            precio_subyacente: { type: Number, required: true },
            tasa_libre_riesgo: { type: Number, required: true },
            volatilidad: { type: Number, required: true },
        },

        estado: { type: String, enum: ['BORRADOR', 'ABIERTA', 'CERRADA'], default: 'BORRADOR' },
        
        // Aquí guardaremos la foto de las griegas y el capital inicial
        analisis_inicial: {
            credito_neto: Number,
            delta_neto: Number,
            gamma_neta: Number,
            vega_neta: Number,
            theta_neta: Number,
            acciones_requeridas: Number, // Para neutralizar el Delta
        },
        
        // Historial de ajustes (compras/ventas de acciones para mantener Delta Neutral)
        ajustes: [
            {
                fecha: { type: Date, default: Date.now },
                precio_subyacente: Number,
                accion: { type: String, enum: ['COMPRA', 'VENTA'] },
                cantidad_acciones: Number,
                delta_antes: Number,
                delta_despues: Number,
                pl_acumulado: Number,
            }
        ]
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('gamma_scalpings', gammaScalpingSchema, 'gamma_scalpings');
