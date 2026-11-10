import mongoose from 'mongoose';

function esOpcion() { return this.tipo_operacion !== 'ACCIONES'; }
function esAcciones() { return this.tipo_operacion === 'ACCIONES'; }
// En BORRADOR la prima puede faltar: /ejecutar la toma de la cadena (bid o mid) si no la mandaron
function opcionConPrima() { return this.tipo_operacion !== 'ACCIONES' && this.estado !== 'BORRADOR'; }

const posicionSchema = new mongoose.Schema(
    {
        ticker        : { type: String, required: true, uppercase: true, trim: true },
        tipo_operacion: { type: String, enum: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'], required: true },
        estado        : { type: String, enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'ASIGNADA', 'EXPIRADA', 'CANCELADA'], default: 'BORRADOR' },

        strike           : { type: Number, min: 0, required: [esOpcion, 'strike es obligatorio para opciones.'] },
        fecha_vencimiento: { type: Date, required: [esOpcion, 'fecha_vencimiento es obligatoria para opciones.'] },
        prima_cobrada    : { type: Number, min: 0, required: [opcionConPrima, 'prima_cobrada es obligatoria para opciones que no están en BORRADOR.'] },

        contratos     : { type: Number, required: true, min: 1 },
        precio_entrada: { type: Number, min: 0, required: [esAcciones, 'precio_entrada es obligatorio para ACCIONES.'] },
        fecha_apertura: { type: Date, required: true },
        fecha_cierre  : { type: Date },

        ciclo_id: { type: String, index: true },
        primas_totales: { type: Number, default: 0 },

        // Costo base por acción del ciclo: K del put − Σ primas cobradas (put + calls). null si no aplica.
        costo_base_ajustado: { type: Number, default: null },

        cadena_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cadenas_opciones' },

        // UUID de la estrategia en la tabla estrategias de Supabase (opcional; lo pide el plan para The Wheel)
        estrategia_id: { type: String, trim: true, default: null },

        // Símbolo OCC de la opción (lo llena /ejecutar). Antes se asignaba sin estar en el esquema y se perdía.
        simbolo_occ: { type: String, uppercase: true, trim: true },

        // Datos de la orden en el broker (antes se asignaban sin estar en el esquema y Mongoose los descartaba)
        broker: {
            nombre          : { type: String },
            orden_id        : { type: String },
            estado_orden    : { type: String },
            precio_ejecucion: { type: Number },
            enviada_en      : { type: Date },
            actualizada_en  : { type: Date },
        },
    },
    { timestamps: true, versionKey: false }
);

// Consultas del ciclo (crear call cubierta, avanzar, resumen y estado en vivo) y listados por ticker/estado
posicionSchema.index({ ciclo_id: 1, tipo_operacion: 1, estado: 1 });
posicionSchema.index({ ticker: 1, estado: 1 });
posicionSchema.index({ estrategia_id: 1 });

export default mongoose.model('posiciones', posicionSchema, 'posiciones');