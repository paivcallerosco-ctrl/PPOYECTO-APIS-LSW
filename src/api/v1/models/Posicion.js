import mongoose from 'mongoose';

// Validaciones condicionales según el tipo de operación
// (function normal, no flecha: Mongoose pasa el documento en `this`)
function esOpcion() { return this.tipo_operacion !== 'ACCIONES'; }
function esAcciones() { return this.tipo_operacion === 'ACCIONES'; }

// Posición dentro de The Wheel (put vendido, call cubierto o acciones)
const posicionSchema = new mongoose.Schema(
    {
        ticker        : { type: String, required: true, uppercase: true, trim: true },
        tipo_operacion: { type: String, enum: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'], required: true },
        estado        : { type: String, enum: ['ABIERTA', 'CERRADA', 'ASIGNADA', 'EXPIRADA'], default: 'ABIERTA' },

        // Solo aplica cuando la posición es una opción
        strike           : { type: Number, min: 0, required: [esOpcion, 'strike es obligatorio para opciones.'] },
        fecha_vencimiento: { type: Date, required: [esOpcion, 'fecha_vencimiento es obligatoria para opciones.'] },
        prima_cobrada    : { type: Number, min: 0, required: [esOpcion, 'prima_cobrada es obligatoria para opciones.'] }, // por acción

        contratos     : { type: Number, required: true, min: 1 }, // 1 contrato = 100 acciones
        precio_entrada: { type: Number, min: 0, required: [esAcciones, 'precio_entrada es obligatorio para ACCIONES.'] },
        fecha_apertura: { type: Date, required: true },
        fecha_cierre  : { type: Date },

        // De qué cadena de opciones salió el contrato elegido
                // Fase 7: Atributos del ciclo de The Wheel
        ciclo_id: { type: String, index: true }, // Une el Put, las Acciones y el Call
        primas_totales: { type: Number, default: 0 }, // Lo que llevas ganado en el ciclo
        costo_base_ajustado: { type: Number }, // Para las acciones: strike - prima
        cadena_id: { type: mongoose.Schema.Types.ObjectId, ref: 'cadenas_opciones' },
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model(
    'posiciones', 
    posicionSchema, 
    'posiciones');
