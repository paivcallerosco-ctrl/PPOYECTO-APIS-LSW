import mongoose from 'mongoose';

// Catálogo de configuración NO sensible.
// NUNCA guarda llaves, contraseñas, tokens ni secretos (validado en el servicio).
const etiquetaSchema = new mongoose.Schema(
    {
        clave: { type: String, required: true, unique: true, trim: true },
        valor: { type: mongoose.Schema.Types.Mixed, required: true },
        descripcion: { type: String, trim: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('etiquetas', etiquetaSchema, 'etiquetas');
