// =====================================================================================================
// ARCHIVO: models/Posicion.js  →  COLECCIÓN posiciones (THE WHEEL)
// QUÉ: cada pieza del Wheel: vender put (CASH_SECURED_PUT), comprar acciones si te asignan (ACCIONES) y vender call (COVERED_CALL).
// POR QUÉ: el Wheel es un ciclo; ciclo_id junta las piezas y costo_base_ajustado dice a cuánto te salen las acciones.
// CÓMO SE LEE UN MODELO DE MONGOOSE:
//   Schema = el "molde" de cada documento que se guarda en MongoDB (qué campos tiene y de qué tipo).
//   type = tipo de dato (String, Number, Date, Boolean); required = obligatorio; min/max = límites;
//   enum = solo se aceptan esos valores; uppercase = lo pasa a mayúsculas; trim = quita espacios de las orillas;
//   default = valor si no lo mandan; unique = no se puede repetir.
//   timestamps: true = Mongo agrega solo createdAt (creado) y updatedAt (actualizado).
//   versionKey: false = no agrega el campo interno __v.
//   mongoose.model(nombre, schema, colección) = conecta el molde con la colección (la "tabla") de Mongo.
// =====================================================================================================
import mongoose from 'mongoose';

// Funciones para "required" condicional: un campo es obligatorio solo en ciertos casos.
//   esOpcion = no es ACCIONES; esAcciones = sí es ACCIONES; recomprada = estado RECOMPRADA;
//   opcionConPrima = opción que ya no está en BORRADOR (en borrador la prima puede faltar).
function esOpcion() { return this.tipo_operacion !== 'ACCIONES'; }
function esAcciones() { return this.tipo_operacion === 'ACCIONES'; }
function recomprada() { return this.estado === 'RECOMPRADA'; }
// En BORRADOR la prima puede faltar: /ejecutar la toma de la cadena (bid o mid) si no la mandaron
function opcionConPrima() { return this.tipo_operacion !== 'ACCIONES' && this.estado !== 'BORRADOR'; }

// operacionSchema = cerrar antes de tiempo (CERRAR) o cambiar a otro vencimiento/strike (ROLAR) una opción abierta.
const operacionSchema = new mongoose.Schema({
    tipo             : { type: String, enum: ['CERRAR', 'ROLAR'], required: true },
    estado           : { type: String, enum: ['PENDIENTE', 'APLICADA', 'CANCELADA'], default: 'PENDIENTE' },
    orden_id         : String,
    client_order_id  : String,
    estado_orden     : String,
    precio_limite    : Number,          // por acción: recompra (CERRAR) o neto del rol (ROLAR; negativo = crédito)
    recompra_estimada: Number,          // mid de la opción actual al mandar la orden
    precio_ejecucion : Number,
    nuevo            : {                // solo ROLAR: el contrato que se vende
        strike           : Number,
        fecha_vencimiento: Date,
        simbolo_occ      : String,
        prima_estimada   : Number,
    },
    nueva_posicion_id: String,          // solo ROLAR: la posición que se crea al llenarse
    enviada_en       : { type: Date, default: Date.now },
    actualizada_en   : Date,
    aplicada_en      : Date,
}, { _id: false });

const posicionSchema = new mongoose.Schema(
    {
        ticker        : { type: String, required: true, uppercase: true, trim: true },
        tipo_operacion: { type: String, enum: ['CASH_SECURED_PUT', 'COVERED_CALL', 'ACCIONES'], required: true },
        // RECOMPRADA = la opción se recompró antes de vencer (cierre anticipado o rol): la ganancia es prima − recompra.
        // CERRADA en una call significa EJERCIDA (las acciones se vendieron); por eso la recompra es otro estado.
        estado        : { type: String, enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'ASIGNADA', 'EXPIRADA', 'CANCELADA', 'RECOMPRADA'], default: 'BORRADOR' },

        strike           : { type: Number, min: 0, required: [esOpcion, 'strike es obligatorio para opciones.'] },
        fecha_vencimiento: { type: Date, required: [esOpcion, 'fecha_vencimiento es obligatoria para opciones.'] },
        prima_cobrada    : { type: Number, min: 0, required: [opcionConPrima, 'prima_cobrada es obligatoria para opciones que no están en BORRADOR.'] },
        // Precio por acción pagado al recomprar la opción (solo en RECOMPRADA)
        prima_recompra   : { type: Number, min: 0, required: [recomprada, 'prima_recompra es obligatoria en una posición RECOMPRADA.'] },

        contratos     : { type: Number, required: true, min: 1 },
        precio_entrada: { type: Number, min: 0, required: [esAcciones, 'precio_entrada es obligatorio para ACCIONES.'] },
        fecha_apertura: { type: Date, required: true },
        fecha_cierre  : { type: Date },

        ciclo_id: { type: String, index: true },
        primas_totales: { type: Number, default: 0 },

        // Costo base por acción del ciclo: K del put − Σ primas cobradas (put + calls). null si no aplica.
        // EJEMPLO costo base: vendes put 100 por $2 y luego call por $1.50 → 100 − 2 − 1.50 = 96.50 por acción.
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
            client_order_id : { type: String },
            // Candado mientras se manda una orden: evita que dos peticiones al mismo tiempo manden dos órdenes
            enviando        : { type: Boolean },
            enviando_desde  : { type: Date },
        },

        // Operaciones sobre una opción ya ABIERTA: cerrar antes del vencimiento (recompra) o rolar.
        // PENDIENTE = la orden está en Alpaca y la posición no cambia todavía; APLICADA = se llenó y ya se aplicó;
        // CANCELADA = Alpaca la canceló, rechazó o expiró y la posición se quedó como estaba.
        operaciones: { type: [operacionSchema], default: [] },
    },
    { timestamps: true, versionKey: false }
);

// Consultas del ciclo (crear call cubierta, avanzar, resumen y estado en vivo) y listados por ticker/estado
// Índices = como el índice de un libro: hacen rápidas las búsquedas por ciclo, por ticker/estado y por estrategia.
posicionSchema.index({ ciclo_id: 1, tipo_operacion: 1, estado: 1 });
posicionSchema.index({ ticker: 1, estado: 1 });
posicionSchema.index({ estrategia_id: 1 });

export default mongoose.model('posiciones', posicionSchema, 'posiciones');