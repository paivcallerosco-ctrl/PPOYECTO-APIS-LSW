import mongoose from 'mongoose';

// Caché de 24 h de las series anuales de la SEC por empresa (lo que no depende del precio).
const financieroCacheSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true, unique: true },
        datos: { type: mongoose.Schema.Types.Mixed, required: true },
        actualizado: { type: Date, required: true },
    },
    { versionKey: false }
);

export default mongoose.model('financiero_cache', financieroCacheSchema, 'financiero_cache');
