import mongoose from 'mongoose';

// Cadena de opciones de un subyacente (base para elegir strikes de The Wheel)
const cadenaOpcionesSchema = new mongoose.Schema(
    {
        activo_subyacente: {
            ticker       : { type: String, required: true, uppercase: true, trim: true },
            nombre       : { type: String, required: true },
            precio_actual: { type: Number, required: true, min: 0 },
        },
        fecha_consulta: { type: Date, required: true },
        fuente        : { type: String, default: 'MANUAL' }, // de dónde salió la cadena

        contratos: [
            {
                tipo             : { type: String, enum: ['CALL', 'PUT'], required: true },
                strike           : { type: Number, required: true, min: 0 },
                fecha_vencimiento: { type: Date, required: true },
                bid              : { type: Number, min: 0 },
                ask              : { type: Number, min: 0 },
                prima            : { type: Number, min: 0 },
                delta            : { type: Number, min: -1, max: 1 }, // para escoger el strike (~0.30)
                volumen          : { type: Number, min: 0 },
                iv               : { type: Number, min: 0 },
                _id: false,
            }
        ]
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model(
    'cadenas_opciones',
    cadenaOpcionesSchema,
    'cadenas_opciones'
);
