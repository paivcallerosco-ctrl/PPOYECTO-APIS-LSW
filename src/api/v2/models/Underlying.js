import mongoose from 'mongoose';

const underlyingSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true, unique: true },
        nombre: { type: String, required: true, trim: true },
        sector: { type: String, trim: true, default: 'SIN_CLASIFICAR' },
        activo: { type: Boolean, default: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('underlyings', underlyingSchema, 'underlyings');
