import mongoose from 'mongoose';

const usuarioSchema = new mongoose.Schema(
    {
        nombre: { type: String, required: true, trim: true },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        password: { type: String, required: true },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('usuarios', usuarioSchema, 'usuarios');