// =====================================================================================================
// ARCHIVO: services/gammaScalping.service.js  →  GAMMA SCALPING: ANALIZAR, GUARDAR, ABRIR, SEGUIR, REBALANCEAR Y CERRAR
// QUÉ ES: compras opciones (normalmente un STRADDLE = call + put del mismo strike) y te cubres con acciones para que la
//   delta total quede en 0. Cuando la acción sube vendes acciones; cuando baja, compras. Así "cosechas" la gamma.
// CUÁNDO GANA: si la acción se mueve más (volatilidad REAL) de lo que pagaste (volatilidad IMPLÍCITA). Si no, el theta
//   (lo que pierden las opciones cada día) se come la ganancia.
// FÓRMULA CLAVE [Estándar, gamma scalping]: P/L por día ≈ ½ × Γ × S² × (σ_real² − σ_imp²) / 252   (por acción)
//   Γ = gamma neta, S = precio de la acción, σ = volatilidades anuales, 252 = días hábiles en un año.
// FLUJO: analizar (no guarda) → crear (BORRADOR) → ejecutar (orden al broker) → seguimiento → ajustar (rebalanceo) → cerrar.
// VARIABLES QUE SE REPITEN: doc = la posición guardada en Mongo; legs / piernas = las opciones; m = { S, r, q };
//   S = precio de la acción, r = tasa libre de riesgo, q = dividendos.
// =====================================================================================================
import boom from '@hapi/boom';
import GammaScalping from '../models/GammaScalping.js';
import { analizarPosicion, valuarPiernas } from '../quant/multipierna.js';
import {
    MULTIPLICADOR,
    DIAS_HABILES_ANIO,
    perfilGamma,
    accionesDeCobertura,
    nivelesRebalanceo,
    griegasNetasPosicion,
    valorOpciones,
    monteCarloGamma,
    plEsperadoDiario,
} from '../quant/gammaScalping.js';
import { validarObjectId } from './referencias.service.js';
import { getBroker, getBrokerDeOrden, nombreParaGuardar } from './brokers/index.js';
import { apartar, liberar, enviarSinDuplicar } from './ordenSegura.service.js';
import { construirOCC } from '../utils/occ.js';

// MS_POR_DIA = 24 h × 60 min × 60 s × 1000 ms = 86,400,000 (milisegundos en un día).
// COSTOS POR DEFECTO [Práctica]: 0.005 USD por acción y 0.65 USD por contrato son las comisiones típicas de un broker
//   (por ejemplo las tarifas fijas de Interactive Brokers); Alpaca paper no cobra, pero así el P/L no sale "demasiado bonito".
// UMBRAL 10 acciones [Equipo]: no se rebalancea en cada centavo, solo cuando la delta se va ±10 acciones.
// 10 días de simulación y 500 trayectorias (caminos) de Monte Carlo [Equipo]: suficiente para promedios estables sin tardar.
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const UMBRAL_DEFAULT = 10;          // acciones de delta que se toleran antes de rebalancear
const COSTO_ACCION_DEFAULT = 0.005; // USD por acción operada
const COSTO_CONTRATO_DEFAULT = 0.65; // USD por contrato
const DIAS_SIMULACION_DEFAULT = 10;
const TRAYECTORIAS_ANALISIS = 500;
// FACTORES_VOL: volatilidad real = implícita × factor. 0.6 = la acción se mueve 40 % menos de lo que pagaste;
//   1.5 = se mueve 50 % más. EJ: IV 30 % × 1.2 = 36 % real.
const FACTORES_VOL = [0.6, 0.8, 1, 1.2, 1.5]; // volatilidad realizada / implícita para la tabla de escenarios

const presente = (v) => v !== undefined && v !== null && v !== '';

// Los RangeError del motor son errores de entrada: se convierten en 400
// conMotor: ejecuta una función del motor matemático; si se queja de un dato (RangeError) responde 400 en vez de 500.
const conMotor = (fn) => {
    try {
        return fn();
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message);
        throw error;
    }
};

const redondear = (x, d = 4) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)) : x);
const redondearObj = (o) => {
    if (Array.isArray(o)) return o.map(redondearObj);
    if (o && typeof o === 'object' && !(o instanceof Date)) return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, redondearObj(v)]));

    return redondear(o);
};

// numeroOpcional: si no mandan el dato → null; si lo mandan, debe ser número ≥ min (o > min si estricto).
const numeroOpcional = (valor, nombre, { min = 0, estricto = false } = {}) => {
    if (!presente(valor)) return null;
    const n = Number(valor);

    if (!Number.isFinite(n) || (estricto ? n <= min : n < min)) {
        throw boom.badRequest(`${nombre} debe ser un número ${estricto ? 'mayor' : 'mayor o igual'} a ${min}.`);
    }

    return n;
};

// ---------- Armado de la posición ----------

const validarCuerpo = (body) => {
    if (!body || typeof body !== 'object' || Object.keys(body).length === 0) {
        throw boom.badRequest('El cuerpo de la petición está vacío: se necesitan al menos el strike y el mercado.');
    }
    if (!body.mercado || typeof body.mercado !== 'object') {
        throw boom.badRequest('mercado es obligatorio: { precio_subyacente, tasa_libre_riesgo, volatilidad } (y T o fecha_vencimiento).');
    }
};

// Estructuras: LEG (una pierna, como antes), STRADDLE (call + put en el mismo strike), STRANGLE (strikes distintos)
// armarPiernas: arma las patas. STRADDLE = call + put del mismo strike; STRANGLE = call y put con strikes distintos
//   (strike_call / strike_put); LEG = una sola opción. accion_inicial COMPRA (largo gamma) o VENTA.
const armarPiernas = (body) => {
    const accion = String(body.accion_inicial ?? 'COMPRA').trim().toUpperCase();

    if (!['COMPRA', 'VENTA'].includes(accion)) throw boom.badRequest('accion_inicial debe ser COMPRA o VENTA.');
    const cantidad = Number(body.cantidad_contratos ?? 1);
    const estructura = String(body.estructura ?? (presente(body.tipo_opcion) ? 'LEG' : 'STRADDLE')).trim().toUpperCase();
    const primas = body.primas ?? {};
    const ivs = body.ivs ?? {};
    const base = { accion, cantidad, fecha_vencimiento: body.fecha_vencimiento };

    if (estructura === 'LEG') {
        const tipo = String(body.tipo_opcion ?? '').trim().toUpperCase();
        const clave = tipo === 'PUT' ? 'put' : 'call';

        return {
            estructura, accion,
            piernas: [{ ...base, tipo, strike: Number(body.strike), prima: body.prima ?? primas[clave], iv: ivs[clave] }],
        };
    }
    if (estructura === 'STRADDLE') {
        const strike = Number(body.strike);

        return {
            estructura, accion,
            piernas: [
                { ...base, tipo: 'CALL', strike, prima: primas.call, iv: ivs.call },
                { ...base, tipo: 'PUT', strike, prima: primas.put, iv: ivs.put },
            ],
        };
    }
    if (estructura === 'STRANGLE') {
        const kc = Number(body.strike_call);
        const kp = Number(body.strike_put);

        if (!(kp < kc)) throw boom.badRequest('En un strangle strike_put debe ser menor que strike_call.');

        return {
            estructura, accion,
            piernas: [
                { ...base, tipo: 'CALL', strike: kc, prima: primas.call, iv: ivs.call },
                { ...base, tipo: 'PUT', strike: kp, prima: primas.put, iv: ivs.put },
            ],
        };
    }

    throw boom.badRequest('estructura debe ser LEG, STRADDLE o STRANGLE.');
};

// leerReglas: umbral de rebalanceo y comisiones; si no los mandan se usan los de arriba.
const leerReglas = (body) => ({
    umbral: numeroOpcional(body.umbral_delta_acciones, 'umbral_delta_acciones') ?? UMBRAL_DEFAULT,
    costoAccion: numeroOpcional(body.costo_por_accion, 'costo_por_accion') ?? COSTO_ACCION_DEFAULT,
    costoContrato: numeroOpcional(body.costo_por_contrato, 'costo_por_contrato') ?? COSTO_CONTRATO_DEFAULT,
});

// ---------- POST /estrategias/gamma-scalping/analizar ----------

const nucleo = (body) => {
    validarCuerpo(body);
    const { estructura, accion, piernas } = armarPiernas(body);
    const reglas = leerReglas(body);
    const analisis = conMotor(() => analizarPosicion(piernas, body.mercado));
    const legs = analisis.piernas;
    const m = {
        S: Number(body.mercado.precio_subyacente),
        r: Number(body.mercado.tasa_libre_riesgo),
        q: presente(body.mercado.dividendos) ? Number(body.mercado.dividendos) : 0,
    };

    return { estructura, accion, analisis, legs, m, reglas, contratos: legs.reduce((a, p) => a + p.cantidad, 0) };
};

// volatilidadPromedio = suma de la IV de cada pata / número de patas. EJ: call 31 %, put 29 % → 30 %.
const volatilidadPromedio = (legs) => legs.reduce((a, p) => a + p.volatilidad, 0) / legs.length;

// Análisis a partir del núcleo ya armado (así `crear` no arma y simula la posición dos veces)
// analizarNucleo: junta todo el análisis. Del motor (quant/gammaScalping.js) salen:
//   acciones de cobertura = −(delta neta por acción × 100), redondeado. EJ: delta +0.12 → vender 12 acciones.
//   movimiento de equilibrio diario = √(2 × |theta por día hábil| / gamma): lo que la acción debe moverse al día para pagar el theta.
//   volatilidad de equilibrio = (movimiento de equilibrio / S) × √252.
const analizarNucleo = (body, n) => {
    const { estructura, accion, analisis, legs, m, reglas, contratos } = n;
    const perfil = perfilGamma(legs, m);
    const sigmaImp = volatilidadPromedio(legs);
    const avisos = [...analisis.avisos];

    // 1. Cobertura inicial: acciones = −(Δ neta por acción × 100)
    const { objetivo: acciones } = accionesDeCobertura(analisis.griegas_netas.delta);
    const niveles = nivelesRebalanceo(legs, m, reglas.umbral, acciones);

    // 2. Qué tan caro es el theta frente a lo que la acción suele moverse
    const tabla = FACTORES_VOL.map((f) => {
        const volReal = sigmaImp * f;
        const plDia = plEsperadoDiario(legs, m, volReal) * MULTIPLICADOR;

        return { vol_realizada: volReal, contra_implicita: f, pl_esperado_dia: plDia };
    });

    // 3. Monte Carlo: ¿cuánto gana o pierde en los próximos días con distintas volatilidades realizadas?
    const Tmin = Math.min(...legs.map((p) => p.T));
    // diasMax: no se simulan más días hábiles que los que le quedan a la opción más cercana a vencer (T × 252 − 1).
    const diasMax = Math.ceil(Tmin * DIAS_HABILES_ANIO) - 1;
    const pedidos = numeroOpcional(body.dias_simulacion, 'dias_simulacion', { min: 0, estricto: true });
    const dias = Math.min(pedidos != null ? Math.floor(pedidos) : DIAS_SIMULACION_DEFAULT, diasMax);
    let simulacion = null;

    if (dias >= 1) {
        const volUsuario = numeroOpcional(body.volatilidad_realizada, 'volatilidad_realizada', { min: 0, estricto: true });
        // Si mandan la volatilidad real esperada se simula solo esa; si no, 3 escenarios: 80 %, 100 % y 125 % de la IV.
        const factores = volUsuario != null ? [volUsuario / sigmaImp] : [0.8, 1, 1.25];
        const opc = { dias, trayectorias: TRAYECTORIAS_ANALISIS, umbralAcciones: reglas.umbral, costoPorAccion: reglas.costoAccion, costoPorContrato: reglas.costoContrato };

        simulacion = {
            supuesto: 'Movimiento browniano geométrico, IV constante, cobertura diaria con el umbral indicado y costos incluidos. '
                + 'Montos en USD de toda la posición.',
            horizonte_dias_habiles: dias,
            escenarios: factores.map((f) => ({
                contra_implicita: f,
                ...conMotor(() => monteCarloGamma(legs, m, { volReal: sigmaImp * f, ...opc })),
            })),
        };
    } else {
        avisos.push('Faltan menos de 2 días hábiles al vencimiento: no se simula (el gamma es extremo y el theta se come la prima).');
    }

    // 4. Avisos propios de la estrategia
    if (perfil.gamma_neta <= 0) {
        avisos.push('La posición NO tiene gamma positiva: vender opciones es "reverse gamma scalping" (corto gamma), '
            + 'gana si la acción se mueve poco y pierde si se mueve mucho. El gamma scalping clásico compra opciones.');
    }
    if (Tmin * 365 < 7) avisos.push('Menos de 7 días al vencimiento: la gamma es muy alta, pero el theta diario también; el margen de error es mínimo.');
    if (perfil.volatilidad_equilibrio != null && sigmaImp > 0) {
        avisos.push(`La posición solo gana si la volatilidad realizada supera ≈ ${(perfil.volatilidad_equilibrio * 100).toFixed(1)}% `
            + `(la implícita pagada es ${(sigmaImp * 100).toFixed(1)}%).`);
    }
    avisos.push('Las acciones de cobertura son una recomendación: este servicio no envía órdenes de acciones al broker.');

    const comprar = acciones > 0;
    const nota = acciones === 0
        ? 'La posición ya está delta-neutral: no hace falta comprar ni vender acciones.'
        : comprar
            ? `Debes COMPRAR ${acciones} acciones para neutralizar el Delta.`
            : `Debes VENDER ${Math.abs(acciones)} acciones para neutralizar el Delta.`;

    return {
        ...analisis,
        avisos,
        estructura,
        accion_inicial: accion,
        // Se conserva el bloque de la versión anterior (lo usa la spec y los .http)
        gamma_scalping_info: {
            acciones_requeridas_para_delta_neutral: acciones,
            nota,
        },
        cobertura: redondearObj({
            acciones_requeridas: acciones,
            accion: acciones === 0 ? 'NINGUNA' : comprar ? 'COMPRA' : 'VENTA',
            // capital de cobertura = |acciones| × precio. EJ: 12 acciones × $200 = $2,400.
            // costo inicial = contratos × 0.65 + |acciones| × 0.005. EJ: 2 × 0.65 + 12 × 0.005 = $1.36.
            capital_cobertura_usd: Math.abs(acciones) * m.S,
            umbral_delta_acciones: reglas.umbral,
            niveles_rebalanceo: niveles,
            costo_inicial_usd: contratos * reglas.costoContrato + Math.abs(acciones) * reglas.costoAccion,
            regla: `Cada vez que la delta total (opciones + acciones) pase de ±${reglas.umbral} acciones, comprar o vender para volver a 0. `
                + 'Eso obliga a vender cuando sube y comprar cuando baja.',
        }),
        perfil_gamma: redondearObj(perfil),
        escenarios_volatilidad: redondearObj(tabla),
        simulacion: redondearObj(simulacion),
        lectura: perfil.movimiento_breakeven_dia != null
            ? `La acción debe moverse al menos $${perfil.movimiento_breakeven_dia.toFixed(2)} (${(perfil.movimiento_breakeven_dia_pct * 100).toFixed(2)}%) `
                + `al día para que la gamma pague el theta de $${Math.abs(perfil.theta_dia_por_contrato).toFixed(2)} diarios.`
            : 'Sin gamma positiva y theta negativa no hay un movimiento de equilibrio que calcular.',
    };
};

export const analizar = (body) => analizarNucleo(body, nucleo(body));

// ---------- POST /estrategias/gamma-scalping ----------

// crear: guarda la posición en BORRADOR (o ABIERTA si abrir: true, para llevar el libro a mano sin broker).
export const crear = async (body) => {
    validarCuerpo(body);
    if (!presente(body.ticker)) throw boom.badRequest('ticker es obligatorio.');
    if (!presente(body.fecha_vencimiento)) throw boom.badRequest('fecha_vencimiento es obligatoria para guardar la posición.');

    const n = nucleo(body);
    const analisis = analizarNucleo(body, n);
    const { estructura, accion, legs, m, reglas, contratos } = n;
    const sigmaImp = volatilidadPromedio(legs);
    const abrir = body.abrir === true;
    const acciones = analisis.gamma_scalping_info.acciones_requeridas_para_delta_neutral;
    const ticker = String(body.ticker).trim().toUpperCase();

    const doc = new GammaScalping({
        ticker,
        estructura,
        tipo_opcion: estructura === 'LEG' ? legs[0].tipo : undefined,
        strike: estructura === 'LEG' || estructura === 'STRADDLE' ? legs[0].strike : undefined,
        strike_call: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'CALL').strike : undefined,
        strike_put: estructura === 'STRANGLE' ? legs.find((p) => p.tipo === 'PUT').strike : undefined,
        piernas: legs.map((p) => ({
            accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad,
            prima: p.prima, iv: p.volatilidad, fecha_vencimiento: p.fecha_vencimiento,
            prima_origen: p.prima_origen,
            // Símbolo OCC del contrato (estándar de opciones de EE. UU.); lo usa POST /:id/ejecutar
            simbolo_occ: conMotor(() => construirOCC({ ticker, fecha_vencimiento: p.fecha_vencimiento, tipo: p.tipo, strike: p.strike })),
        })),
        fecha_vencimiento: body.fecha_vencimiento,
        cantidad_contratos: Number(body.cantidad_contratos ?? 1),
        accion_inicial: accion,
        mercado: {
            precio_subyacente: m.S,
            tasa_libre_riesgo: m.r,
            volatilidad: numeroOpcional(body.mercado.volatilidad, 'mercado.volatilidad', { estricto: true }) ?? sigmaImp,
            dividendos: m.q,
        },
        umbral_delta_acciones: reglas.umbral,
        costo_por_accion: reglas.costoAccion,
        costo_por_contrato: reglas.costoContrato,
        estado: abrir ? 'ABIERTA' : 'BORRADOR',
        analisis_inicial: {
            credito_neto: analisis.credito_neto,
            delta_neto: analisis.griegas_netas.delta,
            gamma_neta: analisis.griegas_netas.gamma,
            vega_neta: analisis.griegas_netas.vega,
            theta_neta: analisis.griegas_netas.theta,
            acciones_requeridas: acciones,
            gamma_dolar_1pct: analisis.perfil_gamma.gamma_dolar_1pct,
            movimiento_breakeven_dia: analisis.perfil_gamma.movimiento_breakeven_dia,
            volatilidad_equilibrio: analisis.perfil_gamma.volatilidad_equilibrio,
        },
    });

    // abrir: true registra la posición como ABIERTA con la cobertura inicial ya hecha al precio de entrada
    if (abrir) {
        doc.apertura = { fecha: new Date(), precio_subyacente: m.S, prima_neta: analisis.perfil_gamma.prima_neta };
        doc.posicion_acciones = acciones;
        doc.caja_acciones = -acciones * m.S;
        doc.costos_acumulados = contratos * reglas.costoContrato + Math.abs(acciones) * reglas.costoAccion;
    }

    return await doc.save();
};

// ---------- Estado de una posición abierta ----------

// Precio del subyacente: el que manden, o el del broker de la cabecera x-broker (Alpaca por defecto)
// precioActual: VARIABLES: ticker = símbolo, manual = precio_subyacente que manden (para pruebas o mercado cerrado).
const precioActual = async (ticker, manual) => {
    if (presente(manual)) {
        const s = Number(manual);

        if (!(s > 0) || !Number.isFinite(s)) throw boom.badRequest('precio_subyacente debe ser un número mayor a 0.');

        return s;
    }

    let spots = {};

    try {
        spots = await getBroker('alpaca').obtenerSpot([ticker]);
    } catch (error) {
        if (error.isBoom) throw boom.badGateway(`No se pudo obtener el precio de ${ticker} (${error.message}); mándalo en precio_subyacente.`);
        throw error;
    }

    const s = spots[ticker];

    if (!(s > 0)) throw boom.badGateway(`No se pudo obtener el precio de ${ticker}; mándalo en precio_subyacente.`);

    return s;
};

// Revalúa la posición guardada con el precio S de ahora y el tiempo que lleva abierta.
// estadoActual — FÓRMULAS DEL RESULTADO (todo en dólares):
//   P/L opciones = (valor de las opciones hoy − prima pagada) × 100
//   P/L acciones = caja de acciones + acciones en cartera × precio actual (la caja es lo que entró/salió al comprar y vender)
//   delta total = delta de opciones × 100 + acciones en cartera. Si |delta total| > umbral → toca rebalancear.
//   EJ: delta opciones +18, acciones −5 → total +13 > 10 → vender 13 acciones.
const estadoActual = (doc, S, ahora, volActual = null) => {
    if (doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= ahora.getTime())) {
        throw boom.conflict('Una pierna de la posición ya venció: ciérrala o abre una nueva.');
    }

    const mercado = {
        precio_subyacente: S,
        tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo,
        dividendos: doc.mercado.dividendos ?? 0,
        volatilidad: volActual ?? doc.mercado.volatilidad,
        fecha_referencia: ahora,
    };
    const piernas = doc.piernas.map((p) => ({
        accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad,
        prima: p.prima, iv: volActual ?? p.iv, fecha_vencimiento: p.fecha_vencimiento,
    }));
    const legs = conMotor(() => valuarPiernas(piernas, mercado));
    const m = { S, r: mercado.tasa_libre_riesgo, q: mercado.dividendos };

    const g = griegasNetasPosicion(legs, m.S, m.r, m.q);
    const primaNeta = legs.reduce((a, p) => a + p.signo * p.cantidad * p.prima, 0);
    const plOpciones = (valorOpciones(legs, m.S, m.r, m.q) - primaNeta) * MULTIPLICADOR;
    const plAcciones = doc.caja_acciones + doc.posicion_acciones * S;
    const deltaOpciones = g.delta * MULTIPLICADOR;
    const deltaTotal = deltaOpciones + doc.posicion_acciones;
    const aOperar = accionesDeCobertura(g.delta, doc.posicion_acciones).ajuste;
    const apertura = doc.apertura?.fecha ? new Date(doc.apertura.fecha) : null;

    return {
        precio_subyacente: S,
        calculado_en: ahora.toISOString(),
        dias_abierta: apertura ? (ahora.getTime() - apertura.getTime()) / MS_POR_DIA : null,
        volatilidad_usada: volActual ?? 'IV de apertura de cada pierna',
        delta: {
            opciones_en_acciones: deltaOpciones,
            acciones_en_cartera: doc.posicion_acciones,
            total: deltaTotal,
            umbral: doc.umbral_delta_acciones,
        },
        requiere_rebalanceo: Math.abs(deltaTotal) > doc.umbral_delta_acciones,
        acciones_a_operar: aOperar, // + comprar, − vender, para volver a delta 0
        recomendacion: aOperar === 0
            ? 'Delta neutral: no hace falta operar.'
            : `${aOperar > 0 ? 'COMPRAR' : 'VENDER'} ${Math.abs(aOperar)} acciones para volver a delta 0.`,
        niveles_rebalanceo: nivelesRebalanceo(legs, m, doc.umbral_delta_acciones, doc.posicion_acciones),
        griegas_netas: g,
        perfil_gamma: perfilGamma(legs, m),
        resultado: {
            pl_opciones: plOpciones,
            pl_acciones: plAcciones,
            costos: -doc.costos_acumulados,
            pl_total: plOpciones + plAcciones - doc.costos_acumulados,
        },
    };
};

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);

    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');

    return doc;
};

const cargarAbierta = async (id, { conciliar = false } = {}) => {
    const doc = conciliar ? await cargarConciliada(id) : await cargar(id);

    if (doc.estado !== 'ABIERTA') {
        throw boom.conflict('La posición debe estar ABIERTA (ejecútala en el broker con POST /:id/ejecutar y consulta GET /:id/orden, o créala con abrir: true).');
    }

    return doc;
};

// ---------- POST /estrategias/gamma-scalping/:id/ejecutar ----------
// Manda al broker (x-broker: alpaca | webull | ibkr; Alpaca por defecto) la compra de las opciones (el straddle)
// como una sola orden límite. El broker que la recibe se guarda en broker.nombre y /orden, /ajustar y /cerrar van a ese broker.
// Las acciones de cobertura se mandan después: la cobertura inicial cuando la orden se llena (GET /:id/orden) y cada
// rebalanceo en POST /:id/ajustar.

// Estado de la orden (formato de Alpaca; los adaptadores de Webull e IBKR lo traducen) → estado de la posición
// ESTADO_POR_ORDEN: traduce el estado de la orden en el broker al estado de la posición.
const ESTADO_POR_ORDEN = { filled: 'ABIERTA', canceled: 'CANCELADA', expired: 'CANCELADA', rejected: 'RECHAZADA' };

// primaNetaDe: suma de primas con signo (+ si compras, − si vendes) × cantidad = lo que pagas por acción.
const primaNetaDe = (piernas) => piernas.reduce((a, p) => a + (p.accion === 'COMPRA' ? 1 : -1) * p.cantidad * p.prima, 0);

// Símbolo OCC de una pierna (las posiciones guardadas antes de esta versión no lo traen: se arma aquí)
const occDe = (doc, p) => p.simbolo_occ
    ?? conMotor(() => construirOCC({ ticker: doc.ticker, fecha_vencimiento: p.fecha_vencimiento, tipo: p.tipo, strike: p.strike }));

// Orden de Alpaca para abrir (buy_to_open) o cerrar (sell_to_close) todas las piernas.
// `limite` por acción: positivo = débito, negativo = crédito (convención de las órdenes mleg de Alpaca).
// armarOrden: 1 pata → orden simple; 2 o más → orden "mleg" (multi-pierna) con ratio 1 por pata.
//   limit_price con 2 decimales (toFixed(2)) porque el broker solo acepta centavos.
const armarOrden = (doc, { intent, limite, clientOrderId }) => {
    const abrir = intent === 'buy_to_open';
    const base = { type: 'limit', time_in_force: 'day', client_order_id: clientOrderId };

    if (doc.piernas.length === 1) {
        const p = doc.piernas[0];

        return {
            ...base,
            symbol: occDe(doc, p),
            qty: String(p.cantidad),
            side: abrir ? 'buy' : 'sell',
            position_intent: intent,
            limit_price: Math.abs(limite).toFixed(2), // en una sola pata el límite siempre es positivo
        };
    }

    return {
        ...base,
        order_class: 'mleg',
        qty: String(doc.cantidad_contratos),
        limit_price: limite.toFixed(2),
        legs: doc.piernas.map((p) => ({
            symbol: occDe(doc, p),
            ratio_qty: '1',
            side: abrir ? 'buy' : 'sell',
            position_intent: intent,
        })),
    };
};

// ---------- Acciones de cobertura en el broker ----------
// Una posición "vive en el broker" si su orden de apertura se llenó ahí (toda o una parte). Las que se abrieron a mano
// (abrir: true) solo llevan el libro en MongoDB: nunca mandan órdenes.
const enBroker = (doc) => Boolean(doc.broker?.orden_id)
    && (String(doc.broker?.estado_orden ?? '').toUpperCase() === 'FILLED' || Number(doc.broker?.cantidad_ejecutada) > 0);

// Manda una orden de mercado de acciones (firmado: + compra, − venta) y regresa lo que se anota en el libro.
// clientOrderId fijo por operación: si la orden ya había llegado al broker (reintento), se recupera esa en vez de
// mandar otra, y el libro anota lo que de verdad se mandó (cantidad y lado de la orden recuperada).
const enviarAcciones = async (broker, doc, { motivo, firmado, precio, clientOrderId }) => {
    const orden = {
        symbol: doc.ticker,
        qty: String(Math.abs(firmado)),
        side: firmado > 0 ? 'buy' : 'sell',
        type: 'market',
        time_in_force: 'day',
        client_order_id: clientOrderId,
    };
    const resp = await enviarSinDuplicar(broker, orden);
    const qty = Number(resp?.qty);
    const lado = String(resp?.side ?? '').toLowerCase();
    const real = Number.isInteger(qty) && qty > 0 && ['buy', 'sell'].includes(lado) ? (lado === 'buy' ? qty : -qty) : firmado;
    const estado = String(resp?.status ?? '').toLowerCase();
    const precioLleno = Number(resp?.filled_avg_price);
    const llena = estado === 'filled' && Number.isFinite(precioLleno) && precioLleno > 0;

    return {
        firmado: real,
        orden,
        resp,
        llena,
        registro: {
            motivo,
            fecha: new Date(),
            accion: real > 0 ? 'COMPRA' : 'VENTA',
            cantidad: Math.abs(real),
            // Precio con el que se anota en el libro: el de llenado si ya se sabe; si no, el precio de ahora
            // (se corrige solo cuando la orden se llena: conciliarAcciones)
            precio_estimado: llena ? precioLleno : precio,
            ...(llena && { precio_ejecucion: precioLleno, cantidad_ejecutada: Math.abs(real) }),
            orden_id: resp?.id,
            client_order_id: clientOrderId,
            estado_orden: estado.toUpperCase(),
            conciliada: llena,
        },
    };
};

const avisoOrdenAcciones = (envio) => (envio.llena
    ? null
    : `La orden de acciones quedó ${envio.registro.estado_orden || 'PENDIENTE'}: el libro usa el precio de ahora y se corrige solo `
      + 'con el precio real cuando se llene (GET /:id/seguimiento). Si la bolsa está cerrada, se llena en la siguiente apertura.');

// Alpaca no deja voltear una posición de acciones en UNA orden (de corto a largo o de largo a corto):
// responde "insufficient qty available". Por eso, cuando un ajuste cruza el cero, se manda primero la orden
// que deja las acciones en 0 y, ya llena, la que abre el lado contrario.
const ESPERA_LLENADO_MS = 1000;   // cada cuánto se pregunta al broker si ya se llenó
const INTENTOS_LLENADO = 10;      // máximo ~10 segundos de espera

// cruzaCero: true si la orden te pasa de largo a corto (o al revés). EJ: tienes +5 acciones y vendes 8 → quedas en −3.
//   Ahí se manda en 2 órdenes (primero cerrar las 5, luego abrir las 3 en corto), porque el broker lo pide así.
const cruzaCero = (acciones, firmado) => acciones !== 0 && Math.sign(acciones + firmado) === -Math.sign(acciones);

// Pregunta al broker hasta que la orden se llene. Regresa la respuesta del broker si se llenó, o null si se
// canceló/rechazó o si no se llenó a tiempo (por ejemplo, con la bolsa cerrada).
const esperarLlenado = async (broker, ordenId) => {
    if (!ordenId) return null;
    for (let i = 0; i < INTENTOS_LLENADO; i += 1) {
        await new Promise((resolver) => setTimeout(resolver, ESPERA_LLENADO_MS));
        // Si el broker no responde, se sigue intentando (la primera orden ya se mandó: no se puede abortar aquí)
        const r = await broker.consultarOrden(ordenId).catch(() => null);
        const estado = String(r?.status ?? '').toLowerCase();

        if (estado === 'filled') return r;
        if (ESTADOS_SIN_LLENAR.includes(estado)) return null;
    }
    return null;
};

// Anota en el registro de la orden el llenado que se vio al esperar (así ya no queda pendiente de conciliar).
const marcarLlena = (envio, r) => {
    const precio = Number(r?.filled_avg_price);

    if (!(Number.isFinite(precio) && precio > 0)) return;
    envio.llena = true;
    Object.assign(envio.registro, {
        precio_estimado: precio,
        precio_ejecucion: precio,
        cantidad_ejecutada: envio.registro.cantidad,
        estado_orden: 'FILLED',
        conciliada: true,
    });
};

// Compara el libro con el broker: para cada orden de acciones que no se había confirmado, pregunta cómo quedó.
//   - Llena: corrige la caja con el precio real (el libro la había anotado con el precio estimado).
//   - Cancelada / rechazada / expirada: deshace lo que no se llenó (acciones, caja y costos).
// Cada corrección es UNA operación atómica de MongoDB ("solo si sigue sin conciliar"): dos consultas al mismo tiempo
// no corrigen dos veces. Si el broker no responde, no pasa nada: se vuelve a intentar en la siguiente consulta.
// Regresa cuántas órdenes corrigió (si es > 0 hay que volver a leer la posición).
const ESTADOS_SIN_LLENAR = ['canceled', 'expired', 'rejected'];

// conciliarAcciones: revisa en el broker las órdenes de acciones que quedaron pendientes y corrige caja, acciones y
//   costos con lo que de verdad se llenó (cantidad y precio reales).
const conciliarAcciones = async (doc) => {
    const pendientes = (doc.ordenes_acciones ?? []).filter((o) => o.orden_id && !o.conciliada);

    if (!pendientes.length) return 0;

    let corregidas = 0;

    try {
        const broker = getBrokerDeOrden(doc.broker?.nombre);

        for (const o of pendientes) {
            const r = await broker.consultarOrden(o.orden_id);
            const estado = String(r?.status ?? '').toLowerCase();

            if (estado !== 'filled' && !ESTADOS_SIN_LLENAR.includes(estado)) continue; // sigue viva: se revisa después

            const signo = o.accion === 'COMPRA' ? 1 : -1;
            const reportadas = Number(r?.filled_qty);
            const llenas = Number.isFinite(reportadas) ? Math.min(o.cantidad, Math.max(0, reportadas)) : (estado === 'filled' ? o.cantidad : 0);
            const precio = Number(r?.filled_avg_price);
            const real = Number.isFinite(precio) && precio > 0 ? precio : o.precio_estimado;
            const sinLlenar = o.cantidad - llenas;
            // El libro anotó: caja −= signo · cantidad · estimado. Lo real fue: caja −= signo · llenas · precio real.
            // dCaja = signo × (lo que se anotó con el precio estimado − lo que de verdad se pagó). Corrige la caja a lo real.
            const dCaja = signo * (o.cantidad * o.precio_estimado - llenas * real);
            const dAcciones = -signo * sinLlenar;
            const dCostos = -sinLlenar * doc.costo_por_accion;
            const inc = { caja_acciones: dCaja, posicion_acciones: dAcciones, costos_acumulados: dCostos };

            if (doc.estado === 'CERRADA') {
                // El P/L del cierre ya estaba calculado con el precio estimado: se corrige igual
                const dPl = dCaja + dAcciones * o.precio_estimado;

                inc['cierre.pl_acciones'] = dPl;
                inc['cierre.costos'] = dCostos;
                inc['cierre.pl_total'] = dPl - dCostos;
            }

            const res = await GammaScalping.updateOne(
                { _id: doc._id, ordenes_acciones: { $elemMatch: { client_order_id: o.client_order_id, conciliada: { $ne: true } } } },
                {
                    $set: {
                        'ordenes_acciones.$.conciliada': true,
                        'ordenes_acciones.$.estado_orden': estado.toUpperCase(),
                        'ordenes_acciones.$.cantidad_ejecutada': llenas,
                        ...(llenas > 0 && { 'ordenes_acciones.$.precio_ejecucion': real }),
                    },
                    $inc: inc,
                }
            );

            if (res?.modifiedCount) corregidas += 1;
        }
    } catch (error) {
        // Broker caído, sin llaves o x-mode: offline → el libro se queda como está y se concilia en otra consulta
        if (!error.isBoom) console.error(`Gamma Scalping: no se pudieron conciliar las órdenes de acciones de ${doc._id}.`, error);
    }

    return corregidas;
};

// Lee la posición ya conciliada con el broker
const cargarConciliada = async (id) => {
    const doc = await cargar(id);

    return (await conciliarAcciones(doc)) > 0 ? cargar(id) : doc;
};

const resumenOrdenAcciones = (o) => ({
    motivo: o.motivo, fecha: o.fecha, accion: o.accion, cantidad: o.cantidad,
    precio_estimado: o.precio_estimado, precio_ejecucion: o.precio_ejecucion ?? null,
    orden_id: o.orden_id, estado_orden: o.estado_orden, confirmada: Boolean(o.conciliada),
});

// ejecutar: manda la orden de apertura. Se detiene si alguna prima salió del MODELO y no del mercado.
export const ejecutar = async (id, body = {}) => {
    const doc = await cargar(id);

    if (doc.estado !== 'BORRADOR') throw boom.conflict(`Solo se ejecuta una posición en BORRADOR (estado actual: ${doc.estado}).`);
    if (doc.accion_inicial !== 'COMPRA') {
        throw boom.badData('Solo se ejecuta la versión clásica (accion_inicial: COMPRA). Vender opciones descubiertas lo rechaza el broker.');
    }
    if (doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= Date.now())) {
        throw boom.conflict('Una pierna ya venció: crea una posición con un vencimiento futuro.');
    }
    // En un STRADDLE/STRANGLE cada pierna lleva la misma cantidad y la orden mleg usa ratio 1:1 × cantidad_contratos
    if (doc.piernas.length > 1 && doc.piernas.some((p) => p.cantidad !== doc.cantidad_contratos)) {
        throw boom.badData('Cada pierna debe tener la misma cantidad que cantidad_contratos para mandarla como una orden mleg.');
    }

    // Con primas del modelo (Black-Scholes) el precio límite sería inventado: la orden no se llenaría o se llenaría cara
    const delModelo = doc.piernas.filter((p) => p.prima_origen !== 'MERCADO');

    if (delModelo.length) {
        const detalle = delModelo.map((p) => `${p.tipo} ${p.strike}`).join(' | ');

        throw boom.badData(`No se puede ejecutar: las primas de ${detalle} vienen del modelo Black-Scholes, no del mercado. `
            + 'Vuelve a guardar la posición mandando primas: { call, put } reales de la cadena de opciones '
            + '(GET /recomendaciones ya las trae en body_para_guardar).');
    }

    // Precio límite por acción: la prima neta que se paga (o la que mande el usuario)
    const limite = numeroOpcional(body?.precio_limite, 'precio_limite', { estricto: true }) ?? primaNetaDe(doc.piernas);

    if (!(limite > 0)) throw boom.badRequest('El débito del straddle debe ser mayor a 0.');

    const broker = getBroker('alpaca');            // la cabecera x-broker gana; si no viene, Alpaca
    const nombre = nombreParaGuardar('alpaca');    // ALPACA, WEBULL o IBKR: /orden y /cerrar usan este broker
    // dinero requerido = precio límite × 100 × contratos. EJ: 5.40 × 100 × 2 = $1,080. Se compara con el poder de compra.
    const requerido = limite * MULTIPLICADOR * doc.cantidad_contratos;

    // ¿Alcanza el poder de compra? (si el broker no lo reporta, se deja que el broker decida)
    const cuenta = await broker.obtenerCuenta();
    const disponible = Number(cuenta?.options_buying_power ?? cuenta?.buying_power);

    if (Number.isFinite(disponible) && requerido > disponible) {
        throw boom.badData(`No alcanza el poder de compra: el straddle cuesta ~$${redondear(requerido, 2)} y tienes $${redondear(disponible, 2)}.`);
    }

    const clientOrderId = `gamma-${doc._id}-abrir`;
    const orden = armarOrden(doc, { intent: 'buy_to_open', limite, clientOrderId });

    // Candado: si llegan dos peticiones al mismo tiempo, solo una manda la orden; la otra recibe 409
    await apartar(GammaScalping, doc, { 'broker.orden_id': { $in: [null] } }, `/estrategias/gamma-scalping/${doc._id}/orden`);
    try {
        const resp = await enviarSinDuplicar(broker, orden);

        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre,
            orden_id: resp.id,
            client_order_id: clientOrderId,
            estado_orden: String(resp.status ?? '').toUpperCase(),
            precio_limite: limite,
            enviada_en: new Date(),
        };
        doc.piernas.forEach((p) => { p.simbolo_occ = occDe(doc, p); });
        await doc.save();

        return {
            mensaje: `Orden del straddle enviada a ${nombre}. Consulta GET /:id/orden hasta que se llene; ahí se registra la cobertura inicial.`,
            broker: nombre,
            estado: doc.estado,
            orden_id: resp.id,
            client_order_id: clientOrderId,
            precio_limite: redondear(limite, 2),
            debito_total_usd: redondear(requerido, 2),
            orden_enviada: orden,
            alpaca: resp,
        };
    } finally {
        await liberar(GammaScalping, doc._id);
    }
};

// ---------- GET /estrategias/gamma-scalping/:id/orden ----------
// Revisa en el broker donde se mandó (broker.nombre) la orden de apertura. Si se llenó, la posición pasa a ABIERTA con el precio real pagado
// y se manda al mismo broker la cobertura inicial (orden de mercado de acciones, calculada con el precio de ese momento).
// ?solo_registro=true → la cobertura solo se anota, no se manda.

export const ordenEstado = async (id, query = {}) => {
    const doc = await cargarConciliada(id);

    if (!doc.broker?.orden_id) throw boom.badRequest('Esta posición no tiene una orden enviada al broker (usa POST /:id/ejecutar).');

    // Fuera de ENVIADA la orden de apertura ya no cambia: se responde lo guardado sin consultar al broker
    if (doc.estado !== 'ENVIADA') {
        return {
            estado: doc.estado,
            desde_cache: true,
            broker: doc.broker.nombre ?? null,
            orden: {
                id: doc.broker.orden_id,
                estado_orden: doc.broker.estado_orden ?? null,
                precio_limite: doc.broker.precio_limite ?? null,
                precio_ejecucion: doc.broker.precio_ejecucion ?? null,
                cantidad_ejecutada: doc.broker.cantidad_ejecutada ?? null,
            },
            acciones_en_cartera: doc.posicion_acciones,
            ordenes_acciones: (doc.ordenes_acciones ?? []).map(resumenOrdenAcciones),
        };
    }

    const broker = getBrokerDeOrden(doc.broker?.nombre); // el broker donde se mandó; otra cabecera x-broker → 409
    const orden = await broker.consultarOrden(doc.broker.orden_id);
    const estadoAlpaca = String(orden?.status ?? '').toLowerCase();
    const llenado = Number(orden?.filled_qty ?? 0);
    const precio = Number(orden?.filled_avg_price);
    let nuevo = ESTADO_POR_ORDEN[estadoAlpaca] ?? doc.estado;

    // Cancelada o expirada con una parte llenada: queda abierta solo por los contratos llenados
    if (nuevo === 'CANCELADA' && llenado > 0) nuevo = 'ABIERTA';

    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.cantidad_ejecutada = llenado;
    doc.broker.actualizada_en = new Date();
    if (Number.isFinite(precio) && precio > 0) doc.broker.precio_ejecucion = precio;

    let apertura = null;

    if (nuevo === 'ABIERTA' && doc.estado !== 'ABIERTA') {
        const ahora = new Date();
        const S = await precioActual(doc.ticker, query.precio_subyacente);

        if (llenado > 0 && llenado !== doc.cantidad_contratos) {
            doc.cantidad_contratos = llenado;
            doc.piernas.forEach((p) => { p.cantidad = llenado; });
        }

        // Lo que de verdad se pagó, repartido entre las piernas en proporción a su prima (así el P/L del
        // seguimiento se mide contra el precio real y no contra el límite)
        const pagado = Number.isFinite(precio) && precio > 0 ? precio : doc.broker.precio_limite;
        const primaNeta = primaNetaDe(doc.piernas);

        if (pagado > 0 && primaNeta > 0 && Math.abs(pagado - primaNeta) > 1e-9) {
            // Si el broker llenó a otro precio, se escalan las primas de cada pata. EJ: pagaste 5.50 y el modelo decía 5.00 → × 1.10.
            const factor = pagado / primaNeta;

            doc.piernas.forEach((p) => { p.prima = p.prima * factor; });
        }

        // Cobertura inicial con la delta de ahora (no con la de cuando se guardó el borrador)
        const legs = conMotor(() => valuarPiernas(
            doc.piernas.map((p) => ({ accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad, prima: p.prima, iv: p.iv, fecha_vencimiento: p.fecha_vencimiento })),
            { precio_subyacente: S, tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo, dividendos: doc.mercado.dividendos ?? 0, volatilidad: doc.mercado.volatilidad, fecha_referencia: ahora }
        ));
        const g = griegasNetasPosicion(legs, S, doc.mercado.tasa_libre_riesgo, doc.mercado.dividendos ?? 0);
        const { objetivo } = accionesDeCobertura(g.delta);
        const contratos = doc.piernas.reduce((a, p) => a + p.cantidad, 0);
        let acciones = objetivo;
        let precioAcciones = S;
        let ordenCobertura = null;
        let nota = 'Delta neutral desde el inicio: no hizo falta operar acciones.';

        if (objetivo !== 0 && String(query.solo_registro) === 'true') {
            nota = 'solo_registro: las acciones de cobertura se ANOTARON, no se mandaron al broker.';
        } else if (objetivo !== 0) {
            // Cobertura inicial en el mismo broker. Si el broker la rechaza, la posición queda ABIERTA sin acciones
            // (el straddle ya está comprado) y se cubre después con POST /:id/ajustar.
            try {
                const envio = await enviarAcciones(broker, doc, {
                    motivo: 'COBERTURA_INICIAL', firmado: objetivo, precio: S, clientOrderId: `gamma-${doc._id}-cob`,
                });

                acciones = envio.firmado;
                precioAcciones = envio.registro.precio_estimado;
                doc.ordenes_acciones.push(envio.registro);
                ordenCobertura = { id: envio.resp?.id, estado: envio.resp?.status, orden_enviada: envio.orden };
                nota = avisoOrdenAcciones(envio) ?? `Cobertura inicial llena en ${doc.broker.nombre ?? 'el broker'}.`;
            } catch (error) {
                if (!error.isBoom) throw error;
                acciones = 0;
                nota = `No se pudo mandar la cobertura inicial (${error.message}). La posición quedó SIN acciones de cobertura: `
                    + 'mándala con POST /:id/ajustar.';
            }
        }

        doc.apertura = { fecha: ahora, precio_subyacente: S, prima_neta: primaNetaDe(doc.piernas) };
        doc.posicion_acciones = acciones;
        doc.caja_acciones = acciones === 0 ? 0 : -acciones * precioAcciones;
        doc.costos_acumulados = contratos * doc.costo_por_contrato + Math.abs(acciones) * doc.costo_por_accion;
        doc.analisis_inicial = { ...(doc.analisis_inicial ?? {}), acciones_requeridas: objetivo, delta_neto: g.delta, gamma_neta: g.gamma, vega_neta: g.vega, theta_neta: g.theta };

        apertura = {
            precio_subyacente: S,
            prima_pagada_por_accion: redondear(pagado, 4),
            cobertura_inicial: {
                acciones_requeridas: objetivo,
                acciones,
                accion: acciones === 0 ? 'NINGUNA' : acciones > 0 ? 'COMPRA' : 'VENTA',
                enviada_al_broker: Boolean(ordenCobertura),
                ...(ordenCobertura && { orden: ordenCobertura }),
                nota,
            },
        };
    }

    doc.estado = nuevo;
    await doc.save();

    return redondearObj({
        estado: doc.estado,
        llenada: nuevo === 'ABIERTA',
        broker: doc.broker.nombre ?? null,
        ...(apertura && { apertura }),
        orden_alpaca: orden,
    });
};

// ---------- POST /estrategias/gamma-scalping/:id/cerrar ----------
// Cierra la posición. Si se abrió en un broker: manda ahí la venta de las opciones (límite) y la orden de mercado que
// deja en cero las acciones de cobertura. Si se abrió a mano (o solo_registro: true), solo se registra.
// Calcula el P/L final y deja la posición en CERRADA.

// Valor por acción de las opciones hoy (modelo), o su intrínseco si ya vencieron
// valorOpcionesHoy: si ya venció alguna pata vale su valor intrínseco (call: S − K; put: K − S; nunca menos de 0);
//   si no, se valúa con Black-Scholes.
const valorOpcionesHoy = (doc, S, ahora) => {
    const vencidas = doc.piernas.some((p) => new Date(p.fecha_vencimiento).getTime() <= ahora.getTime());

    if (vencidas) {
        return doc.piernas.reduce((a, p) => {
            const intr = p.tipo === 'CALL' ? Math.max(S - p.strike, 0) : Math.max(p.strike - S, 0);

            return a + (p.accion === 'COMPRA' ? 1 : -1) * p.cantidad * intr;
        }, 0);
    }
    const legs = conMotor(() => valuarPiernas(
        doc.piernas.map((p) => ({ accion: p.accion, tipo: p.tipo, strike: p.strike, cantidad: p.cantidad, prima: p.prima, iv: p.iv, fecha_vencimiento: p.fecha_vencimiento })),
        { precio_subyacente: S, tasa_libre_riesgo: doc.mercado.tasa_libre_riesgo, dividendos: doc.mercado.dividendos ?? 0, volatilidad: doc.mercado.volatilidad, fecha_referencia: ahora }
    ));

    return valorOpciones(legs, S, doc.mercado.tasa_libre_riesgo, doc.mercado.dividendos ?? 0);
};

// cerrar: vende las opciones (sell_to_close, límite negativo = crédito) y liquida las acciones de cobertura.
export const cerrar = async (id, body = {}) => {
    const doc = await cargarConciliada(id);

    if (doc.estado !== 'ABIERTA') throw boom.conflict(`Solo se cierra una posición ABIERTA (estado actual: ${doc.estado}).`);

    const ahora = new Date();
    const S = await precioActual(doc.ticker, body?.precio_subyacente);
    const valorManual = numeroOpcional(body?.valor_opciones, 'valor_opciones');
    const abiertaEnBroker = enBroker(doc) && body?.solo_registro !== true;
    const accionesAlCerrar = doc.posicion_acciones;

    let valor;
    let origen;
    let ordenCierre = null;
    let ordenAcciones = null;
    let precioAcciones = S;         // precio al que se liquidan las acciones de cobertura
    let avisoAcciones = accionesAlCerrar === 0 ? 'No había acciones de cobertura que cerrar.' : null;

    if (abiertaEnBroker) {
        // Venta de las opciones en el broker donde se abrieron. Límite = lo que se quiere recibir (el usuario o el valor de modelo).
        const credito = valorManual ?? valorOpcionesHoy(doc, S, ahora);

        if (!(credito > 0)) throw boom.badRequest('valor_opciones (crédito por acción al vender las opciones) debe ser mayor a 0.');
        const clientOrderId = `gamma-${doc._id}-cerrar`;
        const orden = armarOrden(doc, { intent: 'sell_to_close', limite: -credito, clientOrderId }); // negativo = crédito
        const broker = getBrokerDeOrden(doc.broker?.nombre); // se cierra donde se abrió; otra cabecera x-broker → 409

        await apartar(GammaScalping, doc, { 'broker.orden_cierre_id': { $in: [null] } }, `/estrategias/gamma-scalping/${doc._id}`);
        try {
            const resp = await enviarSinDuplicar(broker, orden);
            const precio = Number(resp?.filled_avg_price);

            doc.broker.orden_cierre_id = resp.id;
            doc.broker.client_order_id_cierre = clientOrderId;
            doc.broker.estado_orden_cierre = String(resp.status ?? '').toUpperCase();
            valor = Number.isFinite(precio) && precio > 0 ? precio : credito;
            origen = String(doc.broker?.nombre ?? 'ALPACA').toUpperCase();
            ordenCierre = { id: resp.id, estado: resp.status, precio_limite: redondear(credito, 2), orden_enviada: orden };

            // Las acciones de cobertura: orden de mercado contraria para quedar en 0 (vender si hay, recomprar si están en corto).
            // Si el broker la rechaza, el cierre se registra igual (las opciones ya se mandaron a vender) y se avisa.
            if (accionesAlCerrar !== 0) {
                try {
                    const envio = await enviarAcciones(broker, doc, {
                        motivo: 'CIERRE', firmado: -accionesAlCerrar, precio: S, clientOrderId: `gamma-${doc._id}-cerrar-acc`,
                    });

                    precioAcciones = envio.registro.precio_estimado;
                    doc.ordenes_acciones.push(envio.registro);
                    ordenAcciones = { id: envio.resp?.id, estado: envio.resp?.status, orden_enviada: envio.orden };
                    avisoAcciones = avisoOrdenAcciones(envio)?.replace('GET /:id/seguimiento', 'GET /:id/orden')
                        ?? 'Las acciones de cobertura se cerraron en el broker.';
                } catch (error) {
                    if (!error.isBoom) throw error;
                    avisoAcciones = `No se pudo mandar el cierre de las ${Math.abs(accionesAlCerrar)} acciones de cobertura (${error.message}): `
                        + 'ciérralas tú en el broker.';
                }
            }
        } finally {
            await liberar(GammaScalping, doc._id);
        }
    } else if (valorManual != null) {
        valor = valorManual;
        origen = 'MANUAL';
    } else {
        valor = valorOpcionesHoy(doc, S, ahora);
        origen = 'MODELO';
    }

    const contratos = doc.piernas.reduce((a, p) => a + p.cantidad, 0);
    const plOpciones = (valor - primaNetaDe(doc.piernas)) * MULTIPLICADOR;
    const plAcciones = doc.caja_acciones + doc.posicion_acciones * precioAcciones;   // las acciones se liquidan a este precio
    // costos de cierre = |acciones| × 0.005 + contratos × 0.65.  P/L final = P/L opciones + P/L acciones − costos.
    const costosCierre = Math.abs(doc.posicion_acciones) * doc.costo_por_accion + contratos * doc.costo_por_contrato;
    const costos = doc.costos_acumulados + costosCierre;

    doc.cierre = {
        fecha: ahora, precio_subyacente: S, valor_opciones: valor, origen_valor: origen,
        pl_opciones: plOpciones, pl_acciones: plAcciones, costos, pl_total: plOpciones + plAcciones - costos,
    };
    doc.caja_acciones += doc.posicion_acciones * precioAcciones;
    doc.posicion_acciones = 0;
    doc.costos_acumulados = costos;
    doc.estado = 'CERRADA';
    await doc.save();

    return redondearObj({
        estado: doc.estado,
        cierre: doc.cierre,
        ...(ordenCierre && { orden_cierre: ordenCierre }),
        ...(ordenAcciones && { orden_acciones: ordenAcciones }),
        aviso: abiertaEnBroker
            ? `Las opciones se mandaron a vender en ${doc.broker?.nombre ?? 'ALPACA'}; el P/L usa el precio límite si todavía no se llena (revísala en GET /orders/:id). `
              + avisoAcciones
            : 'Cierre registrado sin mandar órdenes al broker.',
    });
};

// ---------- GET /estrategias/gamma-scalping/:id/seguimiento ----------

// seguimiento: cómo va la posición ahora mismo (no cambia nada en la base).
export const seguimiento = async (id, query = {}) => {
    const doc = await cargarAbierta(id, { conciliar: true });
    const S = await precioActual(doc.ticker, query.precio_subyacente);
    const vol = numeroOpcional(query.volatilidad_actual, 'volatilidad_actual', { estricto: true });

    return redondearObj({
        id: String(doc._id),
        ticker: doc.ticker,
        estructura: doc.estructura,
        ajustes_realizados: doc.ajustes.length,
        // true = las acciones de cobertura se mandan al broker; false = posición abierta a mano (solo libro)
        cobertura_en_broker: enBroker(doc),
        ordenes_acciones_sin_confirmar: (doc.ordenes_acciones ?? []).filter((o) => o.orden_id && !o.conciliada).length,
        ...estadoActual(doc, S, new Date(), vol),
    });
};

// ---------- POST /estrategias/gamma-scalping/:id/ajustar ----------

// Rebalancea la delta. Sin cantidad_acciones, el servidor calcula cuántas acciones operar para volver a delta 0
// (y solo ajusta si la delta salió del umbral, o si mandan forzar: true). El P/L lo calcula el servidor.
// Si la posición se abrió en un broker, la compra o venta de acciones se MANDA a ese broker (orden de mercado) y luego
// se anota en el libro. Con solo_registro: true, o si la posición se abrió a mano, solo se anota.
// ajustar (rebalanceo): compra o vende las acciones necesarias para volver a delta 0. Si mandan cantidad_acciones
//   se usa esa; si no, solo opera cuando la delta salió de la banda ±umbral (o forzar: true).
export const ajustar = async (id, body = {}) => {
    const doc = await cargarAbierta(id, { conciliar: true });
    const ahora = new Date();
    const S = await precioActual(doc.ticker, body?.precio_subyacente);
    const vol = numeroOpcional(body?.volatilidad_actual, 'volatilidad_actual', { estricto: true });
    const antes = estadoActual(doc, S, ahora, vol);

    let accion = null;
    let cantidad = 0;

    if (presente(body?.cantidad_acciones)) {
        cantidad = Number(body.cantidad_acciones);
        accion = String(body.accion ?? '').trim().toUpperCase();
        if (!Number.isInteger(cantidad) || cantidad < 1) throw boom.badRequest('cantidad_acciones debe ser un entero mayor o igual a 1.');
        if (!['COMPRA', 'VENTA'].includes(accion)) throw boom.badRequest('accion debe ser COMPRA o VENTA.');
    } else if (antes.requiere_rebalanceo || body?.forzar === true) {
        cantidad = Math.abs(antes.acciones_a_operar);
        accion = antes.acciones_a_operar > 0 ? 'COMPRA' : 'VENTA';
    }

    if (cantidad === 0) {
        return redondearObj({
            rebalanceado: false,
            mensaje: `Delta total ${antes.delta.total.toFixed(1)} dentro de la banda ±${antes.delta.umbral}: no hace falta rebalancear.`,
            seguimiento: antes,
        });
    }

    // Lo que se leyó de la base: si cambia antes de guardar, otra solicitud ajustó al mismo tiempo
    const accionesLeidas = doc.posicion_acciones;
    const ajustesLeidos = doc.ajustes.length;

    let firmado = accion === 'COMPRA' ? cantidad : -cantidad;
    let precioOperado = S;
    let envio = null;          // la última orden mandada (la que se reporta en orden_acciones)
    let envios = [];           // todas las órdenes de este ajuste: 1, o 2 si cruzó el cero
    let avisoPartido = null;
    let partido = false;       // true si el ajuste cruzó el cero y se mandó en dos órdenes

    // Orden de acciones al broker donde vive la posición. client_order_id por número de ajuste: dos peticiones al
    // mismo tiempo (doble clic) producen UNA sola orden, y abajo solo una de las dos logra anotarla (la otra → 409).
    if (enBroker(doc) && body?.solo_registro !== true) {
        const broker = getBrokerDeOrden(doc.broker?.nombre); // otra cabecera x-broker → 409
        const clientOrderId = `gamma-${doc._id}-aj-${ajustesLeidos + 1}`;

        if (!cruzaCero(accionesLeidas, firmado)) {
            envios = [await enviarAcciones(broker, doc, { motivo: 'AJUSTE', firmado, precio: S, clientOrderId })];
        } else {
            // Ej.: −6 acciones y hay que comprar 13 → primero compra 6 (queda en 0) y, ya llena, compra 7.
            // Si la primera la rechaza el broker, el error sale igual que antes y el libro no cambia.
            partido = true;
            const cierre = await enviarAcciones(broker, doc, {
                motivo: 'AJUSTE', firmado: -accionesLeidas, precio: S, clientOrderId,
            });
            envios = [cierre];

            const llenado = cierre.llena ? cierre.resp : await esperarLlenado(broker, cierre.resp?.id);
            const resto = firmado - cierre.firmado;

            if (llenado) {
                if (!cierre.llena) marcarLlena(cierre, llenado);
                try {
                    envios.push(await enviarAcciones(broker, doc, {
                        motivo: 'AJUSTE', firmado: resto, precio: S, clientOrderId: `${clientOrderId}-b`,
                    }));
                } catch (error) {
                    if (!error.isBoom) throw error;
                    avisoPartido = `Se cerraron las ${Math.abs(cierre.firmado)} acciones en ${resto > 0 ? 'corto' : 'largo'}, pero el broker `
                        + `rechazó la segunda orden (${resto > 0 ? 'comprar' : 'vender'} ${Math.abs(resto)}): ${error.message}. `
                        + 'Revisa el seguimiento y vuelve a ajustar con "forzar": true.';
                }
            } else {
                avisoPartido = `El broker no deja pasar de ${accionesLeidas < 0 ? 'corto a largo' : 'largo a corto'} en una sola orden: `
                    + `se mandó primero ${cierre.firmado > 0 ? 'comprar' : 'vender'} ${Math.abs(cierre.firmado)} para quedar en 0, `
                    + `pero todavía no se llena. Cuando se llene, ajusta de nuevo con "forzar": true para ${resto > 0 ? 'comprar' : 'vender'} `
                    + `las ${Math.abs(resto)} restantes.`;
            }
        }

        envio = envios.at(-1);
        firmado = envios.reduce((s, e) => s + e.firmado, 0);
        cantidad = Math.abs(firmado);
        accion = firmado > 0 ? 'COMPRA' : 'VENTA';
        // Precio promedio ponderado de las órdenes (con una sola orden es su precio)
        const operadas = envios.reduce((s, e) => s + Math.abs(e.firmado), 0);
        precioOperado = envios.reduce((s, e) => s + Math.abs(e.firmado) * e.registro.precio_estimado, 0) / operadas;
    }

    // Libro de acciones: compras restan efectivo, ventas lo suman (cada orden con su precio)
    const efectivo = envios.length
        ? envios.reduce((s, e) => s + e.firmado * e.registro.precio_estimado, 0)
        : firmado * precioOperado;
    const operadasTotal = envios.length ? envios.reduce((s, e) => s + Math.abs(e.firmado), 0) : cantidad;

    doc.posicion_acciones += firmado;
    doc.caja_acciones -= efectivo;
    doc.costos_acumulados += operadasTotal * doc.costo_por_accion;

    const despues = estadoActual(doc, S, ahora, vol);

    const nuevoAjuste = {
        fecha: ahora,
        precio_subyacente: precioOperado,
        accion,
        cantidad_acciones: cantidad,
        acciones_totales: doc.posicion_acciones,
        delta_antes: antes.delta.total,
        delta_despues: despues.delta.total,
        pl_acumulado: despues.resultado.pl_total,
        origen: envio ? 'BROKER' : 'MANUAL',
        ...(envio && { orden_id: envio.resp?.id }),
    };

    // Control de concurrencia: se guarda SOLO si la posición sigue como se leyó (mismas acciones y mismo número
    // de ajustes). Con doc.save() dos ajustes simultáneos calculaban sobre la misma foto y el segundo pisaba al
    // primero: quedaban dos ajustes en el historial pero las acciones de uno solo.
    const actualizado = await GammaScalping.findOneAndUpdate(
        { _id: doc._id, estado: 'ABIERTA', posicion_acciones: accionesLeidas, ajustes: { $size: ajustesLeidos } },
        {
            $set: {
                posicion_acciones: doc.posicion_acciones,
                caja_acciones: doc.caja_acciones,
                costos_acumulados: doc.costos_acumulados,
            },
            $push: {
                ajustes: nuevoAjuste,
                // Una orden: se agrega tal cual (como siempre). Dos (cruzó el cero): las dos con $each.
                ...(envios.length === 1 && { ordenes_acciones: envio.registro }),
                ...(envios.length > 1 && { ordenes_acciones: { $each: envios.map((e) => e.registro) } }),
            },
        },
        { new: true }
    );

    if (!actualizado) {
        throw boom.conflict('Otra solicitud ajustó esta posición al mismo tiempo. Consulta el seguimiento y vuelve a intentar.');
    }

    const ultimo = actualizado.ajustes[actualizado.ajustes.length - 1];

    return {
        rebalanceado: true,
        ajuste: {
            fecha: ultimo.fecha,
            precio_subyacente: redondear(ultimo.precio_subyacente),
            accion: ultimo.accion,
            cantidad_acciones: ultimo.cantidad_acciones,
            acciones_totales: ultimo.acciones_totales,
            delta_antes: redondear(ultimo.delta_antes),
            delta_despues: redondear(ultimo.delta_despues),
            pl_acumulado: redondear(ultimo.pl_acumulado, 2),
            enviada_al_broker: Boolean(envio),
        },
        ...(envio && {
            orden_acciones: { broker: doc.broker?.nombre ?? null, id: envio.resp?.id, estado: envio.resp?.status, orden_enviada: envio.orden },
            // Cuando cruzó el cero: las dos órdenes (cerrar el lado anterior y abrir el nuevo), o solo la primera
            ...(partido && {
                ordenes_partidas: envios.map((e) => ({ id: e.resp?.id, estado: e.registro.estado_orden, orden_enviada: e.orden })),
            }),
            ...((avisoPartido ?? avisoOrdenAcciones(envio)) && { aviso: avisoPartido ?? avisoOrdenAcciones(envio) }),
        }),
        seguimiento: redondearObj(despues),
        posicion: actualizado,
    };
};

// ---------- GET /estrategias/gamma-scalping (?ticker=&estado=&limite=&pagina=) ----------

// listar: 50 por página por defecto, máximo 200.
export const listar = async (query = {}) => {
    const filtro = {};
    if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || 50, 1), 200);
    const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);

    const [total, items] = await Promise.all([
        GammaScalping.countDocuments(filtro),
        GammaScalping.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);

    return { total, pagina, limite, items };
};

// ---------- GET /estrategias/gamma-scalping/:id ----------

export const obtener = async (id) => {
    validarObjectId(id);
    const doc = await GammaScalping.findById(id);

    if (!doc) throw boom.notFound('Posición de Gamma Scalping no encontrada.');

    return doc;
};

// ---------- DELETE /estrategias/gamma-scalping/:id (ABIERTA pide ?confirmar=true) ----------
// Borrar solo quita el registro de MongoDB: NO cancela órdenes ni cierra opciones o acciones en el broker.

// eliminar: si está ABIERTA o ENVIADA pide ?confirmar=true. Borrar aquí NO cancela nada en el broker.
export const eliminar = async (id, query = {}) => {
    const doc = await obtener(id);

    if (['ABIERTA', 'ENVIADA'].includes(doc.estado) && String(query.confirmar) !== 'true') {
        throw boom.conflict(`La posición está ${doc.estado} (puede tener una orden o ajustes registrados): manda ?confirmar=true para borrarla. `
            + 'Borrar NO cancela nada en el broker.');
    }

    await doc.deleteOne();

    return doc;
};