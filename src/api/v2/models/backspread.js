import mongoose from 'mongoose';

const backspreadSchema = new mongoose.Schema(
    {
        ticker: {
            type: String,
            required: true,
            uppercase: true,
            trim: true,
        },

        estrategia: {
            type: String,
            default: 'BACKSPREAD',
            immutable: true,
        },

        tipo_opcion: {
            type: String,
            required: true,
            enum: ['CALL', 'PUT'],
        },

        ratio: {
            corto: {
                type: Number,
                default: 1,
                immutable: true,
            },
            largo: {
                type: Number,
                default: 2,
                immutable: true,
            },
        },

        k1: {
            type: Number,
            required: true,
            min: 0,
        },

        k2: {
            type: Number,
            required: true,
            min: 0,
        },

        primas: {
            k1: {
                type: Number,
                required: true,
                min: 0,
            },
            k2: {
                type: Number,
                required: true,
                min: 0,
            },
        },

        mercado: {
            precio_subyacente: {
                type: Number,
                required: true,
                min: 0,
            },
            T: {
                type: Number,
                required: true,
                min: 0,
            },
            tasa_libre_riesgo: {
                type: Number,
                required: true,
            },
            volatilidad: {
                type: Number,
                required: true,
                min: 0,
            },
            dividendos: {
                type: Number,
                default: 0,
            },
        },
    },
    {
        timestamps: true,
    }
);

const Backspread = mongoose.model(
    'Backspread',
    backspreadSchema
);

export default Backspread;