import mongoose from 'mongoose';

// IV en el dinero de cada empresa, una por día (sirve para calcular el IV Rank cuando hay suficiente historia).
const ivHistorialSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true },
        fecha: { type: String, required: true }, // AAAA-MM-DD (un registro por día)
        iv: { type: Number, required: true }, // decimal
        vencimiento: { type: String, default: null },
        contratos: { type: Number, default: null },
    },
    { timestamps: true, versionKey: false }
);
ivHistorialSchema.index({ ticker: 1, fecha: 1 }, { unique: true });

export default mongoose.model('iv_historial', ivHistorialSchema, 'iv_historial');
