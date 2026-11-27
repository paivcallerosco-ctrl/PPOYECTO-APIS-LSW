// =====================================================================================================
// ARCHIVO: services/gammaScalpingRecomendar.service.js  →  TOP 5 EMPRESAS PARA GAMMA SCALPING
// (Este archivo ya traía comentarios línea por línea; aquí solo se agrega el resumen y el origen de los números.)
// EN UNA FRASE: compras un straddle (call + put en el dinero) y vas comprando/vendiendo acciones para quedar neutral;
//   ganas si la acción se mueve MÁS (HV) de lo que pagaste en volatilidad (IV).
// =====================================================================================================
// Recomendación de Gamma Scalping para GET /recomendaciones: las 5 mejores empresas para comprar un straddle
// en el dinero y cubrirlo con acciones, ya con el contrato y la cobertura inicial escogidos, sin que el usuario mande nada.
//
// La idea: el straddle cuesta la volatilidad IMPLÍCITA (IV); la cobertura cobra la volatilidad REALIZADA (HV).
// Conviene cuando la acción se mueve más de lo que el mercado cobra por moverse, con opciones líquidas.
//
// Funciona en dos etapas para gastar pocas llamadas a Alpaca (igual que PMCC):
//   1. Con las barras diarias (ya descargadas en lote) se ordenan todas las acciones por movimiento realizado y liquidez.
//   2. Solo a las FINALISTAS se les pide la cadena de opciones (1 llamada por finalista), se arma el straddle ATM,
//      se simula la cobertura sobre los últimos días reales (backtest) y se califica.
// Los pesos son una propuesta del equipo; se cambian aquí.
//
// ================================ MAPA DEL ARCHIVO ================================
//  Constantes y PESOS ............ reglas fijas (días, spread máximo, pesos del puntaje)
//  rango() ....................... calificación "en curva" de 0 a 1 entre las empresas
//  metricasAccion() .............. objeto `a`: HV5/20/60, Parkinson, tendencia y liquidez (con las velas)
//  agruparCadena(), mejorStrike() . ordenan la cadena de opciones y eligen el strike en el dinero
//  evaluarFinalista() ............ objeto `e`: el straddle real, sus griegas, backtest y Monte Carlo
//  armarMotivo() ................. el texto "por qué" que se ve en la PWA
//  recomendarGammaScalping() ..... FUNCIÓN PRINCIPAL: el embudo de 7 pasos (PASO 1 … PASO 7)
// Letras que se repiten: a = acción · e = evaluación del straddle · p = e.perfil (griegas) · v = ventaja HV/IV
// ==================================================================================
import { valuarPiernas } from '../quant/multipierna.js';
import { ivNewtonRaphson } from '../quant/iv.js';
import {
    MULTIPLICADOR,
    DIAS_HABILES_ANIO,
    perfilGamma,
    accionesDeCobertura,
    nivelesRebalanceo,
    simularCobertura,
    monteCarloGamma,
} from '../quant/gammaScalping.js';
import { volatilidadRealizada, volatilidadParkinson } from '../quant/volatilidad.js';
import { getBrokerDatos as getBroker } from './brokers/index.js'; // cadena completa (precio teórico si falta cotización)
import { leerOCC } from '../utils/occ.js';

// NÚMEROS [Práctica / Equipo]:
//   VENTANA 21-50 días (objetivo 30): straddle de ~1 mes (gamma alta sin que el theta lo destruya tan rápido).
//   SPREAD_MAX 20 %: gamma scalping opera muchas veces; con spreads grandes cada rebalanceo cuesta demasiado.
//   UMBRAL_DELTA 10 acciones: se rebalancea cuando la delta se mueve ±10 acciones (no en cada centavo).
//   BACKTEST_DIAS 15 hábiles ≈ 3 semanas reales; Monte Carlo 400 caminos de 10 días (suficiente para percentiles 5 y 95).
//   MARGEN_PRECIO ±7 %: strikes cerca del dinero; COSTO_MIN_STRADDLE 4 %: un straddle ATM cuesta ≈ 0.8 × σ × √T × precio [Brenner-Subrahmanyam 1988],
//     que a 30 días y σ ≈ 25 % da 0.8 × 0.25 × 0.287 ≈ 5.7 %; 4 % es un piso barato para filtrar por capital.
const TOP = 5;
const FINALISTAS = 10;
// Si con las 10 primeras no salen 5 recomendadas, se siguen revisando de 4 en 4 hasta MAX_REVISAR [Equipo]
// (antes, si las 10 fallaban por spread o por IV > HV, la estrategia salía vacía aunque hubiera más candidatas).
const MAX_REVISAR = 30;
const CONCURRENCIA = 4;          // cadenas pedidas a la vez
const MIN_BARRAS = 30;           // para HV de 20 días con holgura
const TASA_LIBRE_RIESGO = 0.05;
const VENTANA = { desde: 21, hasta: 50, objetivo: 30 }; // vencimiento del straddle, en días de calendario
const SPREAD_MAX = 0.20;         // (ask − bid) / mid por pierna: gamma scalping opera mucho, necesita opciones líquidas
const UMBRAL_DELTA = 10;         // acciones de delta que se toleran antes de rebalancear
const BACKTEST_DIAS = 15;        // días hábiles reales (máximo) sobre los que se prueba la cobertura
const MC_TRAYECTORIAS = 400;
const MC_DIAS = 10;
const MARGEN_PRECIO = 0.07;      // la cadena se pide solo ±7% alrededor del precio (strikes cerca del dinero)
const COSTO_MIN_STRADDLE = 0.04; // un straddle cuesta al menos ~4% del precio: filtro barato por poder de compra

// PESOS [Equipo] (suman 1.00): 35 % ventaja HV/IV, 25 % backtest, 15 % spread, 15 % tendencia de volatilidad, 10 % liquidez.
const PESOS = {
    ventaja_vol: 0.35,    // HV de referencia contra la IV pagada: positivo = opciones baratas
    backtest: 0.25,       // qué habría dado la cobertura con los movimientos reales de los últimos días
    spread: 0.15,         // spread bid-ask del straddle (menos es mejor): cada rebalanceo y la salida lo pagan
    tendencia_vol: 0.15,  // HV de 5 días contra HV de 20: >1 = la acción se está moviendo más ahora
    liquidez: 0.10,       // volumen negociado de las dos opciones del straddle
};

const r2 = (x) => Number(Number(x).toFixed(2));
const r4 = (x) => Number(Number(x).toFixed(4));
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const usd = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;
const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);
const conPrecio = (c) => c && c.bid > 0 && c.ask > 0 && c.ask >= c.bid;
const mid = (c) => (c.bid + c.ask) / 2;
// spreadRel = (ask − bid) / mid. EJ: bid 1.90, ask 2.10 → 0.20 / 2.00 = 10 %.
const spreadRel = (c) => (c.ask - c.bid) / mid(c);

// Lugar relativo 0..1 dentro del grupo (1 = el mejor). Los valores nulos quedan al final.
// Ejemplo con 3 empresas: la mejor saca 1, la de en medio 0.5 y la peor 0 (como calificar "en curva").
// menosEsMejor = true se usa para el spread (entre más angosto, mejor).
const rango = (items, valor, menosEsMejor = false) => {
    const conValor = items.filter((x) => valor(x) != null && Number.isFinite(valor(x)));
    const orden = [...conValor].sort((a, b) => (menosEsMejor ? valor(a) - valor(b) : valor(b) - valor(a)));
    const n = orden.length;
    const mapa = new Map(orden.map((x, i) => [x, n === 1 ? 1 : 1 - i / (n - 1)]));

    return (x) => mapa.get(x) ?? 0;
};

// Corre fn sobre cada elemento con máximo `limite` a la vez
const enLotes = async (items, limite, fn) => {
    const resultados = Array.from({ length: items.length });
    let siguiente = 0;

    const trabajador = async () => {
        while (siguiente < items.length) {
            const i = siguiente++;

            resultados[i] = await fn(items[i]);
        }
    };

    await Promise.all(Array.from({ length: Math.min(limite, items.length) }, trabajador));

    return resultados;
};

// ---------- Etapa 1: métricas de la acción con sus barras diarias ----------

const metricasAccion = (ticker, barras, spot) => {
    // ENTRA: ticker ('GOOGL'), barras (velas diarias {t, o, h, l, c, v}: fecha, apertura, máximo, mínimo, cierre, volumen)
    //        y spot (precio de ahora). SALE: el objeto `a` con las métricas de la acción.
    if (!Array.isArray(barras) || !(spot > 0)) return null;
    // b = una vela; b.c = su cierre (la letra que usa Alpaca). filter(Number.isFinite) tira los vacíos o no numéricos.
    const cierres = barras.map((b) => b.c).filter(Number.isFinite);

    // Con menos de 30 cierres no hay historia suficiente: la empresa no se evalúa.
    if (cierres.length < MIN_BARRAS) return null;
    const volumenes = barras.map((b) => b.v).filter(Number.isFinite);
    // Volatilidad histórica (quant/volatilidad.js): MISMA fórmula, 3 ventanas distintas.
    // Toma los últimos n+1 cierres → rendimientos ln(hoy/ayer) → desviación estándar → × √252 (anualizada).
    // HV5 = cómo se mueve esta semana · HV20 = el último mes (≈ la vida del straddle) · HV60 = los últimos 3 meses
    const hv5 = volatilidadRealizada(cierres, 5);
    const hv20 = volatilidadRealizada(cierres, 20);
    const hv60 = volatilidadRealizada(cierres, 60);

    if (hv20 == null) return null;

    return {
        ticker,
        spot,
        cierres,
        hv5,
        hv20,
        hv60,
        // HV de referencia: pesa más lo reciente (60% 20 días, 40% 60 días)
        hv_ref: hv60 != null ? 0.6 * hv20 + 0.4 * hv60 : hv20,
        // Parkinson: usa máximo (h) y mínimo (l) de 20 velas → ve el movimiento DENTRO del día que el cierre no muestra
        parkinson20: volatilidadParkinson(barras, 20),
        // Tendencia = HV5 / HV20: mayor que 1 → se está moviendo más ahora que en el mes
        tendencia_vol: hv5 != null ? hv5 / hv20 : null,
        // Liquidez: promedio de acciones negociadas en 20 días × precio = dólares por día
        volumen_dolar_20d: volumenes.length >= 20 ? promedio(volumenes.slice(-20)) * spot : 0,
    };
};

// ---------- Etapa 2: straddle ATM con la cadena real ----------

// Agrupa los snapshots por vencimiento y strike: { fecha → { strike → { call, put } } }
const agruparCadena = (snapshots) => {
    const porFecha = {};

    for (const [occ, snap] of Object.entries(snapshots)) {
        let meta;

        try { meta = leerOCC(occ); } catch { continue; }

        // Traduce el formato del broker (latestQuote.bp = bid, latestQuote.ap = ask) a nombres claros
        const c = {
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid: snap?.latestQuote?.bp ?? null,
            ask: snap?.latestQuote?.ap ?? null,
            delta: snap?.greeks?.delta ?? null,
            iv: snap?.impliedVolatility ?? null,
            // Volumen diario negociado del contrato de opción, no el de la acción subyacente.
            volumen: Number.isFinite(Number(snap?.dailyBar?.v)) ? Number(snap.dailyBar.v) : null,
        };

        ((porFecha[meta.fecha_vencimiento] ??= {})[meta.strike] ??= {})[meta.tipo === 'CALL' ? 'call' : 'put'] = c;
    }

    return porFecha;
};

// Strike más cercano al precio que tenga call y put con precio y spreads aceptables
const mejorStrike = (strikes, spot) => {
    // 1) solo strikes donde la call Y el put tienen precio · 2) ordena por cercanía al precio actual
    // 3) se queda con el primero cuyas DOS patas tengan spread ≤ 20% (SPREAD_MAX)
    const cercanos = Object.entries(strikes)
        .map(([k, par]) => ({ k: Number(k), par }))
        .filter(({ par }) => conPrecio(par.call) && conPrecio(par.put))
        .sort((a, b) => Math.abs(a.k - spot) - Math.abs(b.k - spot));

    return cercanos.find(({ par }) => spreadRel(par.call) <= SPREAD_MAX && spreadRel(par.put) <= SPREAD_MAX) ?? null;
};

// IV de una pierna: la del snapshot, o calculada desde el precio medio si no vino
const ivPierna = (c, tipo, spot, strike, T) => {
    if (c.iv > 0) return c.iv;
    const r = ivNewtonRaphson(tipo, mid(c), spot, strike, T, TASA_LIBRE_RIESGO);

    return r.convergio ? r.iv : null;
};

// ENTRA: `a` (una finalista). SALE: `e`, la evaluación de SU straddle real (o { descarte: 'motivo' }).
const evaluarFinalista = async (a, broker) => {
    // Pide la cadena: vencimientos de 21 a 50 días y strikes a ±7% del precio.
    // getBroker aquí es getBrokerDatos: si un contrato llega sin bid/ask (mercado cerrado), se valúa con precio
    // teórico Black-Scholes y la respuesta general lo avisa en fuente_datos.precios_teoricos (cadenaCompleta.js).
    const crudo = await getBroker(broker).obtenerCadena(a.ticker, {
        vencimiento_desde: fechaEnDias(VENTANA.desde),
        vencimiento_hasta: fechaEnDias(VENTANA.hasta),
        strike_gte: r2(a.spot * (1 - MARGEN_PRECIO)),
        strike_lte: r2(a.spot * (1 + MARGEN_PRECIO)),
    });
    const porFecha = agruparCadena(crudo?.snapshots ?? crudo ?? {});

    // Vencimiento con straddle ATM líquido más cercano al objetivo
    const opciones = Object.entries(porFecha)
        .map(([fecha, strikes]) => ({ fecha, mejor: mejorStrike(strikes, a.spot) }))
        .filter((x) => x.mejor)
        .sort((x, y) => Math.abs(diasHasta(x.fecha) - VENTANA.objetivo) - Math.abs(diasHasta(y.fecha) - VENTANA.objetivo));

    if (!opciones.length) {
        return { descarte: 'Sin straddle ATM con precio y spread menor a ' + pct(SPREAD_MAX) + ' en los próximos ' + VENTANA.hasta + ' días (¿mercado cerrado o opciones ilíquidas?).' };
    }

    // opciones[0] = el vencimiento más cercano a 30 días. T = años que faltan (días / 365)
    const { fecha, mejor } = opciones[0];
    const { call, put } = mejor.par;
    const T = diasHasta(fecha) / 365;
    const ivC = ivPierna(call, 'CALL', a.spot, mejor.k, T);
    const ivP = ivPierna(put, 'PUT', a.spot, mejor.k, T);

    if (!(ivC > 0) || !(ivP > 0)) return { descarte: 'No se pudo obtener la volatilidad implícita del straddle.' };

    // IV del straddle = promedio de la IV de la call y del put → es la volatilidad que PAGAMOS
    const ivProm = (ivC + ivP) / 2;
    // Usamos el menor volumen de las dos piernas: la liquidez del straddle queda limitada
    // por la pierna menos negociada. Si Alpaca no entrega volumen, queda como null.
    const volumenOpcionesMin = Number.isFinite(call.volumen) && Number.isFinite(put.volumen)
        ? Math.min(call.volumen, put.volumen)
        : null;
    const mercado = { precio_subyacente: a.spot, tasa_libre_riesgo: TASA_LIBRE_RIESGO, volatilidad: ivProm };
    // Las 2 patas: COMPRA call + COMPRA put, mismo strike y vencimiento; prima = punto medio (bid + ask) / 2
    const legs = valuarPiernas(
        [
            { accion: 'COMPRA', tipo: 'CALL', strike: mejor.k, cantidad: 1, prima: mid(call), iv: ivC, fecha_vencimiento: fecha },
            { accion: 'COMPRA', tipo: 'PUT', strike: mejor.k, cantidad: 1, prima: mid(put), iv: ivP, fecha_vencimiento: fecha },
        ],
        mercado
    );3
    const m = { S: a.spot, r: TASA_LIBRE_RIESGO, q: 0 };
    // p = perfil: delta, gamma, theta, vega netas y el movimiento diario de equilibrio √(2θ/Γ)
    const perfil = perfilGamma(legs, m);
    const Tmin = Math.min(...legs.map((p) => p.T));
    const diasMax = Math.ceil(Tmin * DIAS_HABILES_ANIO) - 1;

    // Backtest: los rendimientos reales de los últimos días aplicados al precio de hoy
    // Toma los cierres REALES de los últimos 15 días, los escala al precio de hoy y simula rebalancear cada ±10 acciones.
    const dias = Math.min(BACKTEST_DIAS, diasMax, a.cierres.length - 1);
    const ultimos = a.cierres.slice(-(dias + 1));
    const camino = ultimos.map((c) => (c / ultimos[0]) * a.spot);
    const backtest = simularCobertura(legs, m, camino, { umbralAcciones: UMBRAL_DELTA });
    const prima = perfil.prima_neta * MULTIPLICADOR;

    // Monte Carlo con la volatilidad realizada de referencia
    const mc = monteCarloGamma(legs, m, {
        volReal: a.hv_ref, dias: Math.min(MC_DIAS, diasMax), trayectorias: MC_TRAYECTORIAS, umbralAcciones: UMBRAL_DELTA,
    });

    // Cobertura inicial: acciones = round(−Δ × 100) para quedar delta neutral
    const { objetivo: acciones } = accionesDeCobertura(perfil.delta_neta);

    return {
        // Todo esto es `e`: contrato, IVs, griegas, backtest (con retorno = P/L / prima), Monte Carlo, niveles y spread
        fecha, mejor, call, put, ivC, ivP, ivProm, volumenOpcionesMin, legs, perfil, prima, acciones,
        backtest: { ...backtest, retorno: prima > 0 ? backtest.pl_total / prima : null },
        mc,
        niveles: nivelesRebalanceo(legs, m, UMBRAL_DELTA, acciones),
        spread_promedio: (spreadRel(call) + spreadRel(put)) / 2,
    };
};

// El texto "por qué" que la PWA muestra en cada fila: 4 frases (o 5 con advertencia) unidas con ';'
const armarMotivo = (a, e, ventaja) => {
    const partes = [];

    partes.push(`IV ${pct(e.ivProm)} contra HV ${pct(a.hv_ref)} (${ventaja >= 0 ? '+' : ''}${pct(ventaja)} de ventaja)`);
    partes.push(a.tendencia_vol != null && a.tendencia_vol > 1
        ? `se está moviendo más ahora (HV 5 días ${pct(a.hv5)})`
        : `se está calmando (HV 5 días ${pct(a.hv5 ?? 0)})`);
    partes.push(`debe moverse ≈ ${pct(e.perfil.movimiento_breakeven_dia_pct)} al día para pagar el theta`);
    partes.push(`la cobertura en los últimos ${e.backtest.dias} días hábiles habría dado ${e.backtest.pl_total >= 0 ? '+' : ''}${usd(e.backtest.pl_total)} USD`);
    if (ventaja <= 0) partes.push('OJO: la IV pagada es mayor o igual a la HV, sin ventaja estadística');

    return partes.join('; ');
};

// ==================================================================================
//  FUNCIÓN PRINCIPAL · recomendarGammaScalping
//  Un EMBUDO: entran todas las empresas del universo y salen máximo 5 con su contrato.
//   PASO 1 métricas (a) → PASO 2 capital → PASO 3 10 finalistas → PASO 4 straddle real (e)
//   → PASO 5 capital real y HV > IV → PASO 6 puntaje → PASO 7 la respuesta
//  Los datos (universo, spots, barras, poder_compra, broker) los descarga UNA vez recomendaciones.service.js
// ==================================================================================
/**
 * @param {object} datos  Materia prima compartida por todas las estrategias de /recomendaciones
 * @param {string[]} datos.universo
 * @param {Object<string, number>} datos.spots
 * @param {Object<string, object[]>} datos.barras   barras diarias por ticker (orden cronológico, con o, h, l, c, v)
 * @param {number|null} datos.poder_compra          poder de compra para opciones; null si no se pudo leer
 * @param {string} [datos.broker]
 */
export const recomendarGammaScalping = async ({ universo, spots, barras, poder_compra, broker = 'alpaca' }) => {
    // PASO 1 · Métricas de cada acción (objeto `a`). filter(Boolean) quita las que regresaron null (sin datos).
    const acciones = universo.map((t) => metricasAccion(t, barras[t], spots[t])).filter(Boolean);
    const descartadas = [];

    // PASO 2 · Filtro de capital (barato, sin llamar al broker)
    // Un straddle cuesta al menos ~4% del precio: si ni eso cabe en el poder de compra, no vale la pena pedir su cadena
    const alcanzan = acciones.filter((a) => {
        if (poder_compra != null && a.spot * MULTIPLICADOR * COSTO_MIN_STRADDLE > poder_compra) {
            descartadas.push({ ticker: a.ticker, motivo: `Un straddle de ${a.ticker} costaría más que el poder de compra (${usd(poder_compra)} USD).` });

             return false;
        }

        return true;
    });

    // PASO 3 · 10 finalistas: calificación en curva (0 a 1) de HV de referencia, Parkinson y liquidez,
    // orden de mayor a menor con 0.5·HV + 0.3·Parkinson + 0.2·liquidez, y .slice(0, 10).
    // Solo a estas se les pide la cadena de opciones (1 llamada al broker por empresa).
    const rHv = rango(alcanzan, (a) => a.hv_ref);
    const rPark = rango(alcanzan, (a) => a.parkinson20);
    const rLiq = rango(alcanzan, (a) => a.volumen_dolar_20d);
    const ordenadas = [...alcanzan]
        .sort((a, b) => (0.5 * rHv(b) + 0.3 * rPark(b) + 0.2 * rLiq(b)) - (0.5 * rHv(a) + 0.3 * rPark(a) + 0.2 * rLiq(a)))
        .slice(0, MAX_REVISAR);

    // PASO 4 · Straddle real de cada finalista (objeto `e`), de 4 en 4 (CONCURRENCIA). Si falla → descartadas con su motivo.
    // Primero las FINALISTAS; si no se juntan TOP que pasen capital y HV > IV, se revisan más (hasta MAX_REVISAR).
    const revisar = async (a) => {
        try {
            const e = await evaluarFinalista(a, broker);

            if (e.descarte) {
                descartadas.push({ ticker: a.ticker, motivo: e.descarte });

                return null;
            }

            return { a, e };
        } catch (error) {
            descartadas.push({ ticker: a.ticker, motivo: error.output?.payload?.message ?? error.message });

            return null;
        }
    };
    // ¿Pasaría los filtros 5a y 5b? (para saber si hay que seguir revisando)
    const ventajaDe = ({ a, e }) => a.hv_ref / e.ivProm - 1;
    const pasa = (r) => Boolean(r) && !(poder_compra != null && r.e.prima > poder_compra) && ventajaDe(r) > 0;
    const resultados = await enLotes(ordenadas.slice(0, FINALISTAS), CONCURRENCIA, revisar);
    let siguiente = FINALISTAS;
    while (resultados.filter(pasa).length < TOP && siguiente < ordenadas.length) {
        resultados.push(...(await enLotes(ordenadas.slice(siguiente, siguiente + CONCURRENCIA), CONCURRENCIA, revisar)));
        siguiente += CONCURRENCIA;
    }

    // PASO 5a · Con el precio REAL del straddle (e.prima = (call + put) × 100) se revisa otra vez que quepa
    const candidatasConCapital = resultados.filter(Boolean).filter(({ a, e }) => {
        if (poder_compra != null && e.prima > poder_compra) {
            descartadas.push({ ticker: a.ticker, motivo: `El straddle (${usd(e.prima)} USD) no cabe en el poder de compra (${usd(poder_compra)} USD).` });

            return false;
        }

        return true;
    });

    // PASO 5b · Regla obligatoria de Gamma Scalping: solo recomendar si la HV supera la IV que
    // se pagaría por el straddle. Las empresas sin ventaja se explican en descartadas.
    // ventaja de volatilidad = HV de referencia / IV del straddle − 1. EJ: HV 30 %, IV 25 % → 30/25 − 1 = +20 % (opciones "baratas").
    const candidatas = candidatasConCapital.filter(({ a, e }) => {
        const ventajaVol = a.hv_ref / e.ivProm - 1;

        // !(ventajaVol > 0) también descarta NaN (si faltara un dato)
        if (!(ventajaVol > 0)) {
            descartadas.push({
                ticker: a.ticker,
                motivo: `Se descarta: HV de referencia (${pct(a.hv_ref)}) no supera la IV del straddle (${pct(e.ivProm)}).`,
            });
            return false;
        }

        return true;
    });

    // PASO 6 · Puntaje 0–100 "en curva" (solo contra las candidatas que llegaron aquí) con los PESOS 35/25/15/15/10
    const ventaja = ({ a, e }) => a.hv_ref / e.ivProm - 1;
    const rVen = rango(candidatas, ventaja); // ventaja HV/IV: más es mejor (35%)
    const rBack = rango(candidatas, ({ e }) => e.backtest.retorno); // retorno del backtest sobre la prima: más es mejor (25%)
    const rSpread = rango(candidatas, ({ e }) => e.spread_promedio, true); // spread: MENOS es mejor (15%)
    const rTend = rango(candidatas, ({ a }) => a.tendencia_vol); // tendencia HV5/HV20: más es mejor (15%)
    const rVol = rango(candidatas, ({ e }) => e.volumenOpcionesMin); // volumen de la pata menos negociada: más es mejor (10%)

    const empresas = candidatas
        .map((c) => ({
            c,
            puntaje: r2(100 * (
                PESOS.ventaja_vol * rVen(c) +
                PESOS.backtest * rBack(c) +
                PESOS.spread * rSpread(c) +
                PESOS.tendencia_vol * rTend(c) +
                PESOS.liquidez * rVol(c)
            )),
        }))
        // de mayor a menor puntaje y se queda con TOP = 5
        .sort((x, y) => y.puntaje - x.puntaje)
        .slice(0, TOP)
        // PASO 7 · La ficha de cada empresa (lo que regresa la API; la PWA usa motivo y body_para_guardar)
        .map(({ c, puntaje }, i) => {
            // c = { a, e } · v = ventaja HV/IV · p = griegas del straddle
            const { a, e } = c;
            const v = ventaja(c);
            const p = e.perfil;

            return {
                lugar: i + 1,
                ticker: a.ticker,
                puntaje,
                precio: r2(a.spot),
                con_ventaja: v > 0,
                motivo: armarMotivo(a, e, v),
                // QUÉ comprar: el straddle (call + put, mismo strike y vencimiento)
                contrato: {
                    estructura: 'STRADDLE',
                    strike: e.mejor.k,
                    vencimiento: e.fecha,
                    dias_al_vencimiento: Math.round(diasHasta(e.fecha)),
                    call: { occ: e.call.occ, prima: r2(mid(e.call)), iv: r4(e.ivC), delta: e.call.delta != null ? r4(e.call.delta) : null, volumen: e.call.volumen },
                    put: { occ: e.put.occ, prima: r2(mid(e.put)), iv: r4(e.ivP), delta: e.put.delta != null ? r4(e.put.delta) : null, volumen: e.put.volumen },
                    debito_por_contrato: r2(e.prima),
                },
                // CUÁNTAS acciones para quedar delta neutral y a qué precios toca rebalancear
                cobertura: {
                    acciones_iniciales: e.acciones,
                    accion: e.acciones === 0 ? 'NINGUNA' : e.acciones > 0 ? 'COMPRA' : 'VENTA',
                    capital_cobertura_usd: r2(Math.abs(e.acciones) * a.spot),
                    umbral_delta_acciones: UMBRAL_DELTA,
                    precio_rebalanceo_baja: e.niveles.precio_baja != null ? r2(e.niveles.precio_baja) : null,
                    precio_rebalanceo_sube: e.niveles.precio_sube != null ? r2(e.niveles.precio_sube) : null,
                },
                // Los números del análisis (de a, e, p y v)
                metricas: {
                    iv_straddle: r4(e.ivProm),
                    hv5: a.hv5 != null ? r4(a.hv5) : null,
                    hv20: r4(a.hv20),
                    hv60: a.hv60 != null ? r4(a.hv60) : null,
                    hv_referencia: r4(a.hv_ref),
                    parkinson20: a.parkinson20 != null ? r4(a.parkinson20) : null,
                    ventaja_vol: r4(v),
                    tendencia_vol: a.tendencia_vol != null ? r4(a.tendencia_vol) : null,
                    volatilidad_equilibrio: p.volatilidad_equilibrio != null ? r4(p.volatilidad_equilibrio) : null,
                    movimiento_breakeven_dia: p.movimiento_breakeven_dia != null ? r2(p.movimiento_breakeven_dia) : null,
                    movimiento_breakeven_dia_pct: p.movimiento_breakeven_dia_pct != null ? r4(p.movimiento_breakeven_dia_pct) : null,
                    gamma_dolar_1pct: r2(p.gamma_dolar_1pct),
                    theta_dia_por_contrato: r2(p.theta_dia_por_contrato),
                    vega_1pct_por_contrato: r2(p.vega_1pct_por_contrato),
                    spread_promedio: r4(e.spread_promedio),
                    volumen_minimo_opciones: e.volumenOpcionesMin,
                    volumen_dolar_20d: Math.round(a.volumen_dolar_20d),
                },
                // ¿Habría funcionado? con los movimientos reales de los últimos días
                backtest: {
                    descripcion: `Cobertura simulada con los movimientos reales de los últimos ${e.backtest.dias} días hábiles, con costos.`,
                    dias: e.backtest.dias,
                    pl_total: r2(e.backtest.pl_total),
                    pl_opciones: r2(e.backtest.pl_opciones),
                    pl_acciones: r2(e.backtest.pl_acciones),
                    costos: r2(e.backtest.costos),
                    rebalanceos: e.backtest.rebalanceos,
                    retorno_sobre_prima: e.backtest.retorno != null ? r4(e.backtest.retorno) : null,
                },
                // ¿Qué podría pasar? 400 caminos con la HV (solo informa, NO entra al puntaje)
                monte_carlo: {
                    descripcion: `${MC_TRAYECTORIAS} trayectorias a ${MC_DIAS} días con la volatilidad realizada de referencia (${pct(a.hv_ref)}).`,
                    probabilidad_ganancia: r4(e.mc.probabilidad_ganancia),
                    pl_medio: r2(e.mc.pl_medio),
                    pl_p05: r2(e.mc.pl_p05),
                    pl_p95: r2(e.mc.pl_p95),
                },
                // Listo para POST /estrategias/gamma-scalping (agrega "abrir": true para registrarla abierta).
                // La PWA lo usa tal cual: es el contrato que califica con sus 13 cores y el que guarda.
                body_para_guardar: {
                    ticker: a.ticker,
                    estructura: 'STRADDLE',
                    strike: e.mejor.k,
                    fecha_vencimiento: e.fecha,
                    cantidad_contratos: 1,
                    accion_inicial: 'COMPRA',
                    primas: { call: r2(mid(e.call)), put: r2(mid(e.put)) },
                    ivs: { call: r4(e.ivC), put: r4(e.ivP) },
                    umbral_delta_acciones: UMBRAL_DELTA,
                    mercado: { precio_subyacente: r2(a.spot), tasa_libre_riesgo: TASA_LIBRE_RIESGO, volatilidad: r4(e.ivProm) },
                },
            };
        });

    return {
        // Respuesta: pesos usados, cuántas acciones tenían datos, las 10 finalistas, las empresas (máx. 5) y las descartadas
        criterio: PESOS,
        descripcion: 'Straddle en el dinero a ~30 días cubierto con acciones. Se premia que la volatilidad realizada (HV) supere '
            + 'a la implícita pagada (IV), que la cobertura habría funcionado con los movimientos reales recientes, '
            + 'opciones con spread angosto y una acción cada vez más movida. Cada empresa trae su contrato, la cobertura inicial '
            + 'y los precios en los que toca rebalancear.',
        acciones_con_datos: acciones.length,
        finalistas: ordenadas.slice(0, siguiente).map((a) => a.ticker),
        empresas,
        descartadas,
    };
};