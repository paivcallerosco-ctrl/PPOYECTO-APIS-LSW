// =====================================================================================================
// ARCHIVO: quant/gammaScalping.js  →  MATEMÁTICAS DE LA ESTRATEGIA GAMMA SCALPING
// EN POCAS PALABRAS: compras opciones (por ejemplo call + put del mismo strike = straddle) y cada vez que la
//   acción se mueve, compras o vendes ACCIONES para quedar "neutral" (delta 0). Así vendes caro cuando sube y
//   compras barato cuando baja. Lo que pagas es el desgaste diario de las opciones (theta).
//   Ganas si la acción se mueve MÁS de lo que cobraban las opciones (volatilidad real > volatilidad implícita).
// ORIGEN: fórmulas estándar de cobertura delta (Hull, cap. 19; Sinclair, "Volatility Trading");
//   [Equipo] = umbrales y costos que escogimos nosotros.
// =====================================================================================================
// Motor de Gamma Scalping: matemáticas puras, sin Express, sin base de datos y sin boom.
// Los errores de entrada se lanzan como RangeError; los services los convierten en boom.badRequest.
//
// Idea de la estrategia: se compran opciones (largo gamma, p. ej. un straddle en el dinero) y se cubre la delta
// con acciones. Cada vez que el precio se mueve, la gamma "regala" delta que se vende caro / se compra barato;
// eso es la ganancia de gamma. Su costo es theta. Ganas si la volatilidad REALIZADA supera a la IMPLÍCITA pagada.
//
// Convenciones (ver CLAUDE.md): 1 contrato = 100 acciones; r, q y volatilidad en decimal; T en años;
// theta por día; vega por 1%. Las piernas que recibe este módulo son las que regresa `valuarPiernas`
// de multipierna.js: { tipo, strike, cantidad, signo, T, volatilidad, prima }.
import { precioBS, griegas } from './valuar.js';

// MULTIPLICADOR = 100: un contrato de opciones en EE.UU. controla 100 acciones (regla de la OCC).
// DIAS_HABILES_ANIO = 252: días de bolsa en un año (365 menos fines de semana y festivos).
export const MULTIPLICADOR = 100;
export const DIAS_HABILES_ANIO = 252;
// Un día hábil avanza en promedio 365/252 días de calendario (los fines de semana también restan tiempo)
// 365 / 252 ≈ 1.448: cada día de bolsa "gasta" en promedio 1.448 días de calendario (por los fines de semana),
// y las opciones pierden valor también en sábado y domingo.
export const DIAS_CAL_POR_HABIL = 365 / DIAS_HABILES_ANIO;
const ANIOS_POR_DIA_HABIL = DIAS_CAL_POR_HABIL / 365; // = 1/252

// EPS_T = 0.000000001 años (≈ 0.03 segundos): si a la opción le queda menos que eso, se trata como vencida.
// Se usa para no dividir entre cero en Black-Scholes (√T = 0).
const EPS_T = 1e-9;

// promedio(xs): suma ÷ cantidad.
const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------- Volatilidad realizada ----------
// Vive en quant/volatilidad.js (core compartido por todas las estrategias). Se reexporta aquí para no romper
// a quien ya la importaba de este archivo (por ejemplo scripts/probar-gamma.js).
export { volatilidadRealizada, volatilidadParkinson } from './volatilidad.js';

// ---------- Perfil de la posición ----------

// Suma de una griega de todas las piernas con el precio S y el tiempo `desfase` (años) ya transcurrido.
// `volOverride` reemplaza la volatilidad de las piernas (para estimar con la IV de hoy).
// griegasNetasEn: suma las griegas de TODAS las piernas para tener las de la posición completa.
//   FÓRMULA: total = Σ signo × cantidad × griega de la pierna  (signo = +1 comprada, −1 vendida).
//   EJEMPLO straddle: call delta +0.52 y put delta −0.48, 1 de cada uno comprados → delta neta = +0.04.
//   VARIABLES: legs = piernas; S = precio; r = tasa; q = dividendos; desfase = años que ya pasaron
//     (para simular días después); volOverride = volatilidad a usar en lugar de la de cada pierna;
//     t = tiempo que le queda a la pierna; g = griegas de una pierna; total = suma.
const griegasNetasEn = (legs, S, r, q, desfase = 0, volOverride = null) => {
    const total = { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 };

    for (const p of legs) {
        const t = p.T - desfase;
        const sigma = volOverride ?? p.volatilidad;
        let g;

        // Ya vencida: la delta es 1 (call en el dinero), −1 (put en el dinero) o 0 (fuera del dinero); lo demás vale 0.
        if (t <= EPS_T || S <= 0) {
            // En el vencimiento: delta de 0/1 (call) o −1/0 (put) y sin gamma, theta ni vega
            const itm = p.tipo === 'CALL' ? S > p.strike : S < p.strike;
            g = { delta: itm ? (p.tipo === 'CALL' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
        } else {
            g = griegas(p.tipo, S, p.strike, t, r, sigma, q);
        }

        for (const k of Object.keys(total)) total[k] += p.signo * p.cantidad * g[k];
    }

    return total;
};

export const griegasNetasPosicion = griegasNetasEn;

// Valor total de las opciones (por acción) con precio S y tiempo `desfase` transcurrido. Signo incluido.
// valorOpciones: cuánto valen todas las opciones juntas (por acción) a un precio S y después de "desfase" años.
//   Vencida → valor intrínseco: CALL máx(S − K, 0), PUT máx(K − S, 0).
//   Acción en 0 → el call vale 0 y el put vale el strike traído a hoy (K·e^(−rt)).
//   Normal → precio de Black-Scholes.
export const valorOpciones = (legs, S, r, q, desfase = 0, volOverride = null) =>
    legs.reduce((acc, p) => {
        const t = p.T - desfase;
        const sigma = volOverride ?? p.volatilidad;
        let v;

        if (t <= EPS_T) v = p.tipo === 'CALL' ? Math.max(S - p.strike, 0) : Math.max(p.strike - S, 0);
        else if (S <= 0) v = p.tipo === 'CALL' ? 0 : p.strike * Math.exp(-r * t);
        else v = precioBS(p.tipo, S, p.strike, t, r, sigma, q);

        return acc + p.signo * p.cantidad * v;
    }, 0);

// Acciones necesarias para quedar delta-neutral: −(Δ neta por acción × 100), en enteros.
// accionesDeCobertura: cuántas acciones necesitas para quedar con delta 0.
//   FÓRMULA: objetivo = −(delta neta por acción × 100), redondeado a acciones enteras.
//   EJEMPLO: delta neta +0.35 por acción → objetivo = −35 → vender 35 acciones (en corto).
//   ajuste = lo que falta comprar (+) o vender (−) contra lo que ya tienes.
export const accionesDeCobertura = (deltaNeta, accionesActuales = 0) => {
    const objetivo = Math.round(-deltaNeta * MULTIPLICADOR);

    return { objetivo, ajuste: objetivo - accionesActuales };
};

// perfilGamma: la "ficha técnica" de la posición antes de abrirla.
//   thetaHabil = theta por día de calendario × 1.448 → lo que cuesta cada día de BOLSA.
//   movimientoBE (punto de equilibrio diario) = √(2 × |theta hábil| / gamma)
//     De: ganancia de gamma en un día = ½ × Γ × (movimiento)²  igualada al costo theta del día.
//     EJEMPLO: theta −0.05 dólares/día por acción, gamma 0.02 → √(0.10 / 0.02) = √5 ≈ 2.24 dólares.
//     O sea: la acción tiene que moverse más de $2.24 al día para que la estrategia gane.
//   volEquilibrio = movimientoBE / S × √252: ese mismo movimiento pasado a volatilidad anual.
//     EJEMPLO: 2.24 / 100 × 15.87 ≈ 0.355 → necesitas que la acción se mueva como 35.5% anual.
//   gamma_dolar_1pct = Γ × S² × 0.01 × 100: cuántos dólares de delta gana la posición si la acción se mueve 1%.
//   movimiento_esperado_1sigma_dia = σ / √252 × S: lo que el mercado "espera" que se mueva en un día.
//   pl_gamma_por_movimiento: tabla para movimientos de 0.5, 1, 2, 3 y 5 dólares [Equipo, ejemplos para leer
//     rápido]; pl_neto_dia = ganancia de gamma + theta (lo que queda en el día).
//   VARIABLES: g = griegas netas; prima = lo que pagas (+) o cobras (−) por acción; largoGamma = si la gamma es
//     positiva (compraste opciones); sigmaRef = volatilidad promedio de las piernas.
/**
 * Perfil de gamma de la posición: lo que un operador mira antes de abrir un gamma scalp.
 * @param {object[]} legs   piernas valuadas (ver arriba)
 * @param {object} m        { S, r, q }
 */
export const perfilGamma = (legs, m) => {
    const g = griegasNetasEn(legs, m.S, m.r, m.q);
    const prima = legs.reduce((acc, p) => acc + p.signo * p.cantidad * p.prima, 0); // débito si > 0
    const largoGamma = g.gamma > 0;

    // theta por día de calendario → por día hábil
    const thetaHabil = g.theta * DIAS_CAL_POR_HABIL;

    // Movimiento diario que iguala la ganancia de gamma (½ΓΔS²) con el costo de theta de un día hábil.
    // Con theta ≈ −½ΓS²σ², esto es S·σ/√252: la "barrera diaria" que la acción tiene que superar.
    const movimientoBE = largoGamma && g.theta < 0 ? Math.sqrt((2 * -thetaHabil) / g.gamma) : null;

    // Volatilidad de equilibrio: la realizada anual con la que gamma paga exactamente el theta
    const volEquilibrio = movimientoBE != null ? (movimientoBE / m.S) * Math.sqrt(DIAS_HABILES_ANIO) : null;

    const plGamma = (dS) => 0.5 * g.gamma * dS * dS; // por acción, por un movimiento dS (cobertura continua)

    const sigmaRef = legs.reduce((a, p) => a + p.volatilidad, 0) / legs.length;

    return {
        delta_neta: g.delta,
        gamma_neta: g.gamma,
        theta_neta_dia: g.theta,
        theta_neta_dia_habil: thetaHabil,
        vega_neta_1pct: g.vega,
        prima_neta: prima,                                            // por acción (+ débito / − crédito)
        gamma_dolar_1pct: g.gamma * m.S * m.S * 0.01 * MULTIPLICADOR, // delta (en USD) que gana por cada 1% de movimiento
        theta_dia_por_contrato: g.theta * MULTIPLICADOR,
        vega_1pct_por_contrato: g.vega * MULTIPLICADOR,
        costo_theta_pct_prima_dia: prima > 0 ? (-thetaHabil / prima) : null,
        movimiento_breakeven_dia: movimientoBE,
        movimiento_breakeven_dia_pct: movimientoBE != null ? movimientoBE / m.S : null,
        volatilidad_equilibrio: volEquilibrio,
        movimiento_esperado_1sigma_dia: (sigmaRef / Math.sqrt(DIAS_HABILES_ANIO)) * m.S,
        pl_gamma_por_movimiento: [0.5, 1, 2, 3, 5].map((dS) => ({
            movimiento: dS,
            pl_gamma: plGamma(dS) * MULTIPLICADOR,
            pl_neto_dia: (plGamma(dS) + thetaHabil) * MULTIPLICADOR,
        })),
    };
};

// nivelesRebalanceo: a qué precios tocará volver a comprar/vender acciones.
//   La delta cambia "gamma" por cada dólar que se mueve la acción (aproximación en línea recta).
//   FÓRMULA: precio = S + (delta objetivo − delta actual) / gamma, para +umbral y para −umbral.
//   EJEMPLO: gamma de 4 acciones por dólar, umbral 10 acciones → hay que rebalancear cada 10 / 4 = 2.5 dólares.
//   gammaAcc = gamma × 100 (en acciones); deltaAcc = delta × 100 + acciones que ya tienes.
//   Si la gamma es casi 0 (1e-12) no se puede dividir: regresa null.
/**
 * Precios en los que la delta de la posición (sin acciones) sale de la banda ±`umbralAcciones` y toca rebalancear.
 * Aproximación lineal con la gamma neta (suficiente para un aviso); con la gamma de hoy.
 */
export const nivelesRebalanceo = (legs, m, umbralAcciones, accionesActuales = 0) => {
    const g = griegasNetasEn(legs, m.S, m.r, m.q);
    const gammaAcc = g.gamma * MULTIPLICADOR; // acciones de delta por cada $1 de movimiento
    const deltaAcc = g.delta * MULTIPLICADOR + accionesActuales;

    if (!(Math.abs(gammaAcc) > 1e-12)) return { precio_baja: null, precio_sube: null, movimiento_por_umbral: null };
    const hacia = (objetivo) => m.S + (objetivo - deltaAcc) / gammaAcc;
    const a = hacia(umbralAcciones);
    const b = hacia(-umbralAcciones);

    return {
        precio_baja: Math.min(a, b),
        precio_sube: Math.max(a, b),
        movimiento_por_umbral: Math.abs(umbralAcciones / gammaAcc),
    };
};

// ---------- Simulación de la cobertura (backtest y Monte Carlo) ----------

// simularCobertura: juega la estrategia día por día sobre una lista de precios (backtest o Monte Carlo).
//   Cada día: revalúa las opciones; si la delta total pasa del umbral, compra/vende acciones; al final cierra todo.
//   NÚMEROS POR DEFECTO [Equipo]:
//     umbralAcciones = 10 → solo rebalancea si te desbalanceaste más de 10 acciones (evita operar por centavos).
//     costoPorAccion = 0.005 dólares → comisión + deslizamiento (diferencia entre bid y ask) por acción.
//     costoPorContrato = 0.65 dólares → comisión típica por contrato de opciones (al abrir y al cerrar).
//   P/L FINAL = (valor final de opciones − valor inicial) × 100 + ganancia de las acciones − costos.
//   VARIABLES: dias = días simulados; Tmin = el vencimiento más cercano (la simulación no puede pasarlo);
//     contratos = total de contratos; S0 = precio inicial; valor0 = lo que costaron las opciones;
//     acciones = acciones que tienes; caja = dinero que entró/salió por comprar y vender acciones;
//     costos, rebalanceos, accionesOperadas = contadores; puntos = serie día a día (si se pide).
/**
 * Simula el gamma scalp sobre una trayectoria de precios (uno por día hábil, el primero es el precio de entrada).
 * Cada día: revalúa las opciones con Black-Scholes y el tiempo que les queda; si la delta total (opciones +
 * acciones) sale del umbral, rebalancea comprando o vendiendo acciones. Al final cierra todo a valor de modelo.
 *
 * Supuesto: la IV se mantiene constante (no modela cambios de vega); eso se mide aparte con `vega_neta`.
 *
 * @param {object[]} legs        piernas valuadas
 * @param {object} m             { S (se ignora: manda trayectoria[0]), r, q }
 * @param {number[]} trayectoria precios diarios
 * @param {object} [opc]
 * @param {number} [opc.umbralAcciones=10]   rebalancear si |delta total| supera estas acciones (0 = todos los días)
 * @param {number} [opc.costoPorAccion=0.005] comisión + deslizamiento por acción operada (USD)
 * @param {number} [opc.costoPorContrato=0.65] comisión por contrato al abrir y al cerrar (USD)
 * @param {boolean} [opc.serie=false]        incluir la serie día a día
 */
export const simularCobertura = (legs, m, trayectoria, opc = {}) => {
    const { umbralAcciones = 10, costoPorAccion = 0.005, costoPorContrato = 0.65, serie = false } = opc;

    if (!Array.isArray(trayectoria) || trayectoria.length < 2) {
        throw new RangeError('La trayectoria debe tener al menos 2 precios.');
    }
    if (!(umbralAcciones >= 0)) throw new RangeError('umbralAcciones debe ser mayor o igual a 0.');
    const dias = trayectoria.length - 1;
    const Tmin = Math.min(...legs.map((p) => p.T));

    if (dias * ANIOS_POR_DIA_HABIL >= Tmin) {
        throw new RangeError(`La simulación (${dias} días hábiles) no puede llegar al vencimiento de las opciones.`);
    }

    const contratos = legs.reduce((a, p) => a + p.cantidad, 0);
    const S0 = trayectoria[0];

    // Entrada: se paga la prima de modelo con la IV de cada pierna (para que la simulación no arranque con salto)
    const valor0 = valorOpciones(legs, S0, m.r, m.q, 0);
    let acciones = 0;
    let caja = 0;            // flujo de efectivo de las acciones (compras negativas, ventas positivas)
    let costos = contratos * costoPorContrato;
    let rebalanceos = 0;
    let accionesOperadas = 0;
    const puntos = [];

    // rebalancear: si la delta total se pasó del umbral (o si "forzar" = primer día), ajusta las acciones a delta 0.
    //   Comprar acciones resta caja (−ajuste × S); vender suma caja.
    const rebalancear = (S, desfase, forzar) => {
        const g = griegasNetasEn(legs, S, m.r, m.q, desfase);
        const deltaTotal = g.delta * MULTIPLICADOR + acciones;

        if (forzar || Math.abs(deltaTotal) > umbralAcciones) {
            const ajuste = Math.round(-g.delta * MULTIPLICADOR) - acciones;

            if (ajuste !== 0) {
                acciones += ajuste;
                caja -= ajuste * S;
                costos += Math.abs(ajuste) * costoPorAccion;
                accionesOperadas += Math.abs(ajuste);
                rebalanceos++;
            }
        }
    };

    rebalancear(S0, 0, true); // cobertura inicial

    for (let i = 1; i <= dias; i++) {
        const S = trayectoria[i];
        const desfase = i * ANIOS_POR_DIA_HABIL;

        if (serie) {
            const v = valorOpciones(legs, S, m.r, m.q, desfase);
            const pl = (v - valor0) * MULTIPLICADOR + caja + acciones * S - costos;

            puntos.push({ dia: i, precio: S, acciones, pl_acumulado: pl });
        }
        if (i < dias) rebalancear(S, desfase, false);
    }

    const Sfin = trayectoria[dias];
    const valorFin = valorOpciones(legs, Sfin, m.r, m.q, dias * ANIOS_POR_DIA_HABIL);
    const plOpciones = (valorFin - valor0) * MULTIPLICADOR;
    const plAcciones = caja + acciones * Sfin;

    // Al cerrar: se liquidan las acciones y las opciones
    const costosCierre = Math.abs(acciones) * costoPorAccion + contratos * costoPorContrato;
    const costosTotales = costos + costosCierre;

    return {
        dias,
        precio_inicial: S0,
        precio_final: Sfin,
        pl_opciones: plOpciones,
        pl_acciones: plAcciones,
        costos: costosTotales,
        pl_total: plOpciones + plAcciones - costosTotales,
        rebalanceos,
        acciones_operadas: accionesOperadas,
        prima_pagada: valor0 * MULTIPLICADOR,
        ...(serie && { serie: puntos }),
    };
};

// ---------- Monte Carlo ----------

// Generador pseudoaleatorio con semilla (mulberry32): el mismo análisis siempre da el mismo resultado
// generador (mulberry32): números "al azar" entre 0 y 1 pero REPETIBLES con la misma semilla, para que el mismo
//   análisis siempre dé el mismo resultado. Algoritmo público de Tommy Ettinger (mulberry32); los números
//   0x6d2b79f5, 15, 7, 61 y 14 son parte del algoritmo (no se cambian). 4294967296 = 2³² para pasar a 0..1.
const generador = (semilla) => {
    let a = semilla >>> 0;

    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;

        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

// normalEstandar: convierte dos números al azar (0..1) en uno con forma de campana (media 0, desviación 1).
//   Método de Box-Muller (1958): z = √(−2·ln u) × cos(2π·v). u se cuida para no ser 0 (ln 0 no existe).
const normalEstandar = (rnd) => {
    const u = Math.max(rnd(), 1e-12);
    const v = rnd();

    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

// percentil(ordenado, p): el valor debajo del cual queda el p% de los resultados (con interpolación lineal).
//   EJEMPLO: p = 0.05 → el 5% peor; p = 0.5 → la mediana; p = 0.95 → el 5% mejor.
const percentil = (ordenado, p) => {
    const i = (ordenado.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);

    return ordenado[lo] + (ordenado[hi] - ordenado[lo]) * (i - lo);
};

// monteCarloGamma: simula MIL caminos posibles del precio y juega la estrategia en cada uno.
//   Camino de precios (movimiento browniano geométrico, el mismo supuesto de Black-Scholes):
//     S mañana = S hoy × e^((r − q − σ²/2)·dt + σ·√dt·z), con dt = 1/252 (un día de bolsa) y z al azar.
//   LÍMITES [Equipo]: dias de 1 a 120 y trayectorias de 100 a 20,000, para que el servidor no se congele;
//     semilla 12345 = cualquier número fijo, solo para que se repita igual.
//   RESULTADOS: P/L promedio, mediana, p05 (escenario malo), p95 (escenario bueno), probabilidad de ganar
//     (caminos con P/L > 0 ÷ total) y retorno promedio sobre la prima pagada.
/**
 * Monte Carlo del gamma scalp: simula `trayectorias` caminos con volatilidad REALIZADA `volReal` (movimiento
 * browniano geométrico) y reporta la distribución del P/L total (USD, ya por la cantidad de contratos).
 * @param {number} volReal volatilidad realizada anual que se supone para la acción (decimal)
 */
export const monteCarloGamma = (legs, m, { volReal, dias = 10, trayectorias = 1000, semilla = 12345, ...opc } = {}) => {
    if (!(volReal > 0)) throw new RangeError('volReal debe ser mayor a 0.');
    if (!Number.isInteger(dias) || dias < 1 || dias > 120) throw new RangeError('dias debe ser un entero entre 1 y 120.');
    if (!Number.isInteger(trayectorias) || trayectorias < 100 || trayectorias > 20000) {
        throw new RangeError('trayectorias debe ser un entero entre 100 y 20000.');
    }

    const rnd = generador(semilla);
    const dt = 1 / DIAS_HABILES_ANIO;
    const resultados = [];
    let rebalanceos = 0;

    for (let k = 0; k < trayectorias; k++) {
        const camino = [m.S];

        for (let i = 1; i <= dias; i++) {
            const z = normalEstandar(rnd);

            camino.push(camino[i - 1] * Math.exp((m.r - m.q - 0.5 * volReal * volReal) * dt + volReal * Math.sqrt(dt) * z));
        }
        const res = simularCobertura(legs, m, camino, opc);

        resultados.push(res.pl_total);
        rebalanceos += res.rebalanceos;
    }

    const orden = [...resultados].sort((a, b) => a - b);
    const media = promedio(resultados);
    const prima = valorOpciones(legs, m.S, m.r, m.q, 0) * MULTIPLICADOR;

    return {
        vol_realizada_supuesta: volReal,
        dias,
        trayectorias,
        pl_medio: media,
        pl_mediana: percentil(orden, 0.5),
        pl_p05: percentil(orden, 0.05),
        pl_p95: percentil(orden, 0.95),
        probabilidad_ganancia: resultados.filter((x) => x > 0).length / trayectorias,
        rebalanceos_promedio: rebalanceos / trayectorias,
        retorno_medio_sobre_prima: prima > 0 ? media / prima : null,
    };
};

// P/L esperado teórico por día hábil con cobertura continua: ½·Γ·S²·(σ_real² − σ_imp²)/252 (por acción).
// Es la fórmula clásica del gamma scalping; sirve para ver de un vistazo cuánto gana o pierde cada día.
// plEsperadoDiario: fórmula clásica del gamma scalping (Sinclair; Hull) para ver de un vistazo si gana o pierde.
//   P/L por día = ½ × Γ × S² × (σ_real² − σ_implícita²) / 252   (por acción)
//   EJEMPLO: Γ = 0.02, S = 100, σ_real = 0.40, σ_imp = 0.30 → 0.5 × 0.02 × 10,000 × (0.16 − 0.09) / 252
//     = 100 × 0.07 / 252 ≈ 0.028 dólares por acción por día (positivo: gana porque se mueve más de lo que pagó).
export const plEsperadoDiario = (legs, m, volReal) => {
    const g = griegasNetasEn(legs, m.S, m.r, m.q);
    const sigmaImp = legs.reduce((a, p) => a + p.volatilidad, 0) / legs.length;

    return 0.5 * g.gamma * m.S * m.S * (volReal * volReal - sigmaImp * sigmaImp) * ANIOS_POR_DIA_HABIL;
};