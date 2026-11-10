import mongoose from 'mongoose';

function esOpcion() { return this.tipo_operacion !== 'ACCIONES'; }
function esAcciones() { return this.tipo_operacion === 'ACCIONES'; }

const posicionSchema = new mongoose.Schema(
    {
        ticker        : { type: String, required: true, uppercase: true, trim: true },
        tipo_operacion: { type: String, enum: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'], required: true },
        estado        : { type: String, enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'ASIGNADA', 'EXPIRADA', 'CANCELADA'], default: 'ABIERTA' },

        strike           : { type: Number, min: 0, required: [esOpcion, 'strike es obligatorio para opciones.'] },
        fecha_vencimiento: { type: Date, required: [esOpcion, 'fecha_vencimiento es obligatoria para opciones.'] },
        prima_cobrada    : { type: Number, min: 0, required: [esOpcion, 'prima_cobrada es obligatoria para opciones.'] },

        contratos     : { type: Number, required: true, min: 1 },
        precio_entrada: { type: Number, min: 0, required: [esAcciones, 'precio_entrada es obligatorio para ACCIONES.'] },
        fecha_apertura: { type: Date, required: true },
        fecha_cierre  : { type: Date },

        ciclo_id: { type: String, index: true },
        primas_totales: { type: Number, default: 0 },
        
        // 👇 EL CAMBIO DEFINITIVO: default: null
        costo_base_ajustado: { type: Number, default: null },
        
        cadena_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cadenas_opciones' },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('posiciones', posicionSchema, 'posiciones');