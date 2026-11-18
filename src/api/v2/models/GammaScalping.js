// =====================================================================================================
// ARCHIVO: models/GammaScalping.js  →  COLECCIÓN gamma_scalpings
// QUÉ: guarda cada posición de Gamma Scalping: sus opciones, reglas de cobertura, órdenes, ajustes y cierre.
// POR QUÉ: la estrategia se vive día a día (rebalanceos); aquí queda el historial completo para calcular el P/L.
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

// Pierna de la posición (tal como la valuó el motor al crear la posición)
const piernaSchema = new mongoose.Schema(
    {
        accion: { type: String, enum: ['COMPRA', 'VENTA'], required: true },
        tipo: { type: String, enum: ['CALL', 'PUT'], required: true },
        strike: { type: Number, required: true, min: 0 },
        cantidad: { type: Number, required: true, min: 1 },
        prima: { type: Number, required: true, min: 0 },     // por acción, la que se pagó/cobró al abrir
        iv: { type: Number, min: 0 },                         // volatilidad implícita con la que se valuó
        fecha_vencimiento: { type: Date, required: true },
        // MERCADO = la prima vino del usuario o de la cadena de Alpaca; MODELO = la calculó Black-Scholes.
        // Solo se puede ejecutar en Alpaca con primas de MERCADO (si no, el precio límite sería inventado).
        prima_origen: { type: String, enum: ['MERCADO', 'MODELO'], default: 'MODELO' },
        simbolo_occ: { type: String },                        // símbolo del contrato en Alpaca (AAPL261218C00150000)
    },
    { _id: false }
);

const gammaScalpingSchema = new mongoose.Schema(
    {
        ticker: { type: String, required: true, uppercase: true, trim: true },
        // LEG = una sola pierna · STRADDLE = call + put en el mismo strike · STRANGLE = call y put en strikes distintos
        estructura: { type: String, enum: ['LEG', 'STRADDLE', 'STRANGLE'], default: 'STRADDLE' },

        // Campos de la versión anterior (una sola pierna); se conservan por compatibilidad
        tipo_opcion: { type: String, enum: ['CALL', 'PUT'] },
        strike: { type: Number, min: 0 },
        strike_call: { type: Number, min: 0 },
        strike_put: { type: Number, min: 0 },

        piernas: { type: [piernaSchema], default: [] },
        fecha_vencimiento: { type: Date, required: true },
        cantidad_contratos: { type: Number, required: true, min: 1 },
        // COMPRA = largo gamma (gamma scalping). VENTA = corto gamma ("reverse gamma scalping"), más riesgoso.
        accion_inicial: { type: String, enum: ['COMPRA', 'VENTA'], required: true },

        mercado: {
            precio_subyacente: { type: Number, required: true },
            tasa_libre_riesgo: { type: Number, required: true },
            volatilidad: { type: Number, required: true },
            dividendos: { type: Number, default: 0 },
        },

        // Reglas de cobertura
        // Valores por defecto [Equipo], los mismos de quant/gammaScalping.js: rebalancear al pasar de 10 acciones de
        // delta, costo 0.005 dólares por acción y 0.65 dólares por contrato.
        umbral_delta_acciones: { type: Number, default: 10, min: 0 }, // se rebalancea si |delta total| supera estas acciones
        costo_por_accion: { type: Number, default: 0.005, min: 0 },   // comisión + deslizamiento por acción operada (USD)
        costo_por_contrato: { type: Number, default: 0.65, min: 0 },  // comisión por contrato (USD)

        // BORRADOR → (ejecutar) ENVIADA → (orden llena) ABIERTA → (cerrar) CERRADA.
        // Con abrir: true se brinca a ABIERTA sin pasar por Alpaca (posición registrada a mano).
        // CANCELADA / RECHAZADA: la orden de apertura no se llenó.
        estado: { type: String, enum: ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'CANCELADA', 'RECHAZADA'], default: 'BORRADOR' },

        // Orden de apertura en el broker (se llena en POST /:id/ejecutar y se actualiza en GET /:id/orden)
        broker: {
            nombre: String,                     // ALPACA, WEBULL o IBKR (según x-broker); /orden, /ajustar y /cerrar van a este broker
            orden_id: String,
            client_order_id: String,
            estado_orden: String,               // estado de Alpaca en mayúsculas (ACCEPTED, FILLED, CANCELED…)
            precio_limite: Number,              // débito límite por acción (prima call + prima put)
            precio_ejecucion: Number,           // débito real por acción al llenarse
            cantidad_ejecutada: Number,
            enviada_en: Date,
            actualizada_en: Date,
            // Candado mientras se manda una orden (ordenSegura.service.js): evita dos órdenes por doble clic
            enviando: Boolean,
            enviando_desde: Date,
            // Orden de cierre de las opciones (POST /:id/cerrar)
            orden_cierre_id: String,
            client_order_id_cierre: String,
            estado_orden_cierre: String,
        },

        // Cierre de la posición (POST /:id/cerrar)
        cierre: {
            fecha: Date,
            precio_subyacente: Number,
            valor_opciones: Number,             // por acción, lo que se recibió (o valor de modelo) por las opciones
            origen_valor: { type: String, enum: ['ALPACA', 'WEBULL', 'IBKR', 'MANUAL', 'MODELO'] },
            pl_opciones: Number,
            pl_acciones: Number,
            costos: Number,
            pl_total: Number,
        },

        // Foto de las griegas y de la cobertura inicial
        analisis_inicial: {
            credito_neto: Number,
            delta_neto: Number,
            gamma_neta: Number,
            vega_neta: Number,
            theta_neta: Number,
            acciones_requeridas: Number,            // para neutralizar la delta (negativo = vender)
            gamma_dolar_1pct: Number,               // delta en USD que se gana por cada 1% de movimiento
            movimiento_breakeven_dia: Number,       // USD que debe moverse la acción al día para pagar el theta
            volatilidad_equilibrio: Number,         // volatilidad realizada anual con la que gamma paga el theta
        },

        // Datos de la apertura (se llenan al abrir la posición)
        apertura: {
            fecha: Date,
            precio_subyacente: Number,
            prima_neta: Number,                     // por acción: Σ signo · cantidad · prima (débito > 0)
        },

        // Libro de las acciones de cobertura
        posicion_acciones: { type: Number, default: 0 },   // acciones en cartera (negativo = en corto)
        caja_acciones: { type: Number, default: 0 },       // flujo de efectivo de las acciones (compras −, ventas +)
        costos_acumulados: { type: Number, default: 0 },   // comisiones y deslizamiento pagados (USD)

        // Historial de rebalanceos. delta_antes / delta_despues = delta TOTAL en acciones (opciones + acciones).
        ajustes: [
            {
                fecha: { type: Date, default: Date.now },
                precio_subyacente: Number,
                accion: { type: String, enum: ['COMPRA', 'VENTA'] },
                cantidad_acciones: Number,
                acciones_totales: Number,           // acciones en cartera después del ajuste
                delta_antes: Number,
                delta_despues: Number,
                pl_acumulado: Number,               // P/L total (opciones + acciones − costos) en USD, calculado por el servidor
                origen: { type: String, enum: ['BROKER', 'MANUAL'] }, // BROKER = se mandó la orden de acciones; MANUAL = solo se anotó
                orden_id: String,                   // orden de acciones en el broker (si origen = BROKER)
            },
        ],

        // Órdenes de ACCIONES mandadas al broker: cobertura inicial, cada rebalanceo y el cierre.
        // El libro (posicion_acciones / caja_acciones) se anota al mandarlas con precio_estimado; cuando el broker
        // confirma el llenado se corrige con el precio real y se marca conciliada (gammaScalping.service.js → conciliarAcciones).
        ordenes_acciones: [
            {
                _id: false,
                motivo: { type: String, enum: ['COBERTURA_INICIAL', 'AJUSTE', 'CIERRE'] },
                fecha: { type: Date, default: Date.now },
                accion: { type: String, enum: ['COMPRA', 'VENTA'] },
                cantidad: Number,
                precio_estimado: Number,            // precio con el que se anotó en el libro
                precio_ejecucion: Number,           // precio real de llenado (cuando el broker lo confirma)
                cantidad_ejecutada: Number,
                orden_id: String,
                client_order_id: String,
                estado_orden: String,               // estado en el broker, en mayúsculas (ACCEPTED, FILLED, CANCELED…)
                conciliada: { type: Boolean, default: false }, // true = el libro ya coincide con lo que pasó en el broker
            },
        ],
    },
    { timestamps: true, versionKey: false }
);

export default mongoose.model('gamma_scalpings', gammaScalpingSchema, 'gamma_scalpings');
