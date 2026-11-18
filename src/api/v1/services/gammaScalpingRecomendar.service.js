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

const TOP = 5;
const FINALISTAS = 10;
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
const spreadRel = (c) => (c.ask - c.bid) / mid(c);

// Lugar relativo 0..1 dentro del grupo (1 = el mejor). Los valores nulos quedan al final.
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
    if (!Array.isArray(barras) || !(spot > 0)) return null;
    const cierres = barras.map((b) => b.c).filter(Number.isFinite);

    if (cierres.length < MIN_BARRAS) return null;
    const volumenes = barras.map((b) => b.v).filter(Number.isFinite);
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
        parkinson20: volatilidadParkinson(barras, 20),
        tendencia_vol: hv5 != null ? hv5 / hv20 : null,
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

const evaluarFinalista = async (a, broker) => {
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

    const { fecha, mejor } = opciones[0];
    const { call, put } = mejor.par;
    const T = diasHasta(fecha) / 365;
    const ivC = ivPierna(call, 'CALL', a.spot, mejor.k, T);
    const ivP = ivPierna(put, 'PUT', a.spot, mejor.k, T);

    if (!(ivC > 0) || !(ivP > 0)) return { descarte: 'No se pudo obtener la volatilidad implícita del straddle.' };

    const ivProm = (ivC + ivP) / 2;
    // Usamos el menor volumen de las dos piernas: la liquidez del straddle queda limitada
    // por la pierna menos negociada. Si Alpaca no entrega volumen, queda como null.
    const volumenOpcionesMin = Number.isFinite(call.volumen) && Number.isFinite(put.volumen)
        ? Math.min(call.volumen, put.volumen)
        : null;
    const mercado = { precio_subyacente: a.spot, tasa_libre_riesgo: TASA_LIBRE_RIESGO, volatilidad: ivProm };
    const legs = valuarPiernas(
        [
            { accion: 'COMPRA', tipo: 'CALL', strike: mejor.k, cantidad: 1, prima: mid(call), iv: ivC, fecha_vencimiento: fecha },
            { accion: 'COMPRA', tipo: 'PUT', strike: mejor.k, cantidad: 1, prima: mid(put), iv: ivP, fecha_vencimiento: fecha },
        ],
        mercado
    );3
    const m = { S: a.spot, r: TASA_LIBRE_RIESGO, q: 0 };
    const perfil = perfilGamma(legs, m);
    const Tmin = Math.min(...legs.map((p) => p.T));
    const diasMax = Math.ceil(Tmin * DIAS_HABILES_ANIO) - 1;

    // Backtest: los rendimientos reales de los últimos días aplicados al precio de hoy
    const dias = Math.min(BACKTEST_DIAS, diasMax, a.cierres.length - 1);
    const ultimos = a.cierres.slice(-(dias + 1));
    const camino = ultimos.map((c) => (c / ultimos[0]) * a.spot);
    const backtest = simularCobertura(legs, m, camino, { umbralAcciones: UMBRAL_DELTA });
    const prima = perfil.prima_neta * MULTIPLICADOR;

    // Monte Carlo con la volatilidad realizada de referencia
    const mc = monteCarloGamma(legs, m, {
        volReal: a.hv_ref, dias: Math.min(MC_DIAS, diasMax), trayectorias: MC_TRAYECTORIAS, umbralAcciones: UMBRAL_DELTA,
    });

    const { objetivo: acciones } = accionesDeCobertura(perfil.delta_neta);

    return {
        fecha, mejor, call, put, ivC, ivP, ivProm, volumenOpcionesMin, legs, perfil, prima, acciones,
        backtest: { ...backtest, retorno: prima > 0 ? backtest.pl_total / prima : null },
        mc,
        niveles: nivelesRebalanceo(legs, m, UMBRAL_DELTA, acciones),
        spread_promedio: (spreadRel(call) + spreadRel(put)) / 2,
    };
};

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

/**
 * @param {object} datos  Materia prima compartida por todas las estrategias de /recomendaciones
 * @param {string[]} datos.universo
 * @param {Object<string, number>} datos.spots
 * @param {Object<string, object[]>} datos.barras   barras diarias por ticker (orden cronológico, con o, h, l, c, v)
 * @param {number|null} datos.poder_compra          poder de compra para opciones; null si no se pudo leer
 * @param {string} [datos.broker]
 */
export const recomendarGammaScalping = async ({ universo, spots, barras, poder_compra, broker = 'alpaca' }) => {
    // Etapa 1: movimiento y liquidez con barras 
    const acciones = universo.map((t) => metricasAccion(t, barras[t], spots[t])).filter(Boolean);
    const descartadas = [];

    // Un straddle cuesta al menos ~4% del precio: si ni eso cabe en el poder de compra, no vale la pena pedir su cadena
    const alcanzan = acciones.filter((a) => {
        if (poder_compra != null && a.spot * MULTIPLICADOR * COSTO_MIN_STRADDLE > poder_compra) {
            descartadas.push({ ticker: a.ticker, motivo: `Un straddle de ${a.ticker} costaría más que el poder de compra (${usd(poder_compra)} USD).` });

             return false;
        }

        return true;
    });

    const rHv = rango(alcanzan, (a) => a.hv_ref);
    const rPark = rango(alcanzan, (a) => a.parkinson20);
    const rLiq = rango(alcanzan, (a) => a.volumen_dolar_20d);
    const finalistas = [...alcanzan]
        .sort((a, b) => (0.5 * rHv(b) + 0.3 * rPark(b) + 0.2 * rLiq(b)) - (0.5 * rHv(a) + 0.3 * rPark(a) + 0.2 * rLiq(a)))
        .slice(0, FINALISTAS);

    // Etapa 2: Analizar cadena de opciones solo para las finalistas
    
    const resultados = await enLotes(finalistas, CONCURRENCIA, async (a) => {
        try {
            const e = await evaluarFinalista(a, broker);

            if (e.descarte) {
                descartadas.push({ ticker: a.ticker, motivo: e.descarte });

                return null;
            }
//a: los datos de la acción (HV, Parkinson…).
//e: los datos del straddle (IV, prima, backtest…).
            return { a, e };
        } catch (error) {
            descartadas.push({ ticker: a.ticker, motivo: error.output?.payload?.message ?? error.message });

            return null;
        }
    });

    const candidatasConCapital = resultados.filter(Boolean).filter(({ a, e }) => {
        if (poder_compra != null && e.prima > poder_compra) {
            descartadas.push({ ticker: a.ticker, motivo: `El straddle (${usd(e.prima)} USD) no cabe en el poder de compra (${usd(poder_compra)} USD).` });

            return false;
        }

        return true;
    });

    // Regla obligatoria de Gamma Scalping: solo recomendar si la HV supera la IV que
    // se pagaría por el straddle. Las empresas sin ventaja se explican en descartadas.
    const candidatas = candidatasConCapital.filter(({ a, e }) => {
        const ventajaVol = a.hv_ref / e.ivProm - 1;

        if (!(ventajaVol > 0)) {
            descartadas.push({
                ticker: a.ticker,
                motivo: `Se descarta: HV de referencia (${pct(a.hv_ref)}) no supera la IV del straddle (${pct(e.ivProm)}).`,
            });
            return false;
        }

        return true;
    });

    // Puntaje comparando a las candidatas entre sí
    const ventaja = ({ a, e }) => a.hv_ref / e.ivProm - 1;
    const rVen = rango(candidatas, ventaja);//Clasifica las empresas según su ventaja de volatilidad
    const rBack = rango(candidatas, ({ e }) => e.backtest.retorno);//Clasifica las empresas
    const rSpread = rango(candidatas, ({ e }) => e.spread_promedio, true);//Clasifica las empresas según su ventaja de volatilidad
    const rTend = rango(candidatas, ({ a }) => a.tendencia_vol);//Clasifica las empresas según su tendencia de volatilidad
    const rVol = rango(candidatas, ({ e }) => e.volumenOpcionesMin);//Clasifica las empresas según el volumen negociado de sus opciones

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
        .sort((x, y) => y.puntaje - x.puntaje)
        .slice(0, TOP)
        .map(({ c, puntaje }, i) => {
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
                contrato: {
                    estructura: 'STRADDLE',
                    strike: e.mejor.k,
                    vencimiento: e.fecha,
                    dias_al_vencimiento: Math.round(diasHasta(e.fecha)),
                    call: { occ: e.call.occ, prima: r2(mid(e.call)), iv: r4(e.ivC), delta: e.call.delta != null ? r4(e.call.delta) : null, volumen: e.call.volumen },
                    put: { occ: e.put.occ, prima: r2(mid(e.put)), iv: r4(e.ivP), delta: e.put.delta != null ? r4(e.put.delta) : null, volumen: e.put.volumen },
                    debito_por_contrato: r2(e.prima),
                },
                cobertura: {
                    acciones_iniciales: e.acciones,
                    accion: e.acciones === 0 ? 'NINGUNA' : e.acciones > 0 ? 'COMPRA' : 'VENTA',
                    capital_cobertura_usd: r2(Math.abs(e.acciones) * a.spot),
                    umbral_delta_acciones: UMBRAL_DELTA,
                    precio_rebalanceo_baja: e.niveles.precio_baja != null ? r2(e.niveles.precio_baja) : null,
                    precio_rebalanceo_sube: e.niveles.precio_sube != null ? r2(e.niveles.precio_sube) : null,
                },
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
                monte_carlo: {
                    descripcion: `${MC_TRAYECTORIAS} trayectorias a ${MC_DIAS} días con la volatilidad realizada de referencia (${pct(a.hv_ref)}).`,
                    probabilidad_ganancia: r4(e.mc.probabilidad_ganancia),
                    pl_medio: r2(e.mc.pl_medio),
                    pl_p05: r2(e.mc.pl_p05),
                    pl_p95: r2(e.mc.pl_p95),
                },
                // Listo para POST /estrategias/gamma-scalping (agrega "abrir": true para registrarla abierta)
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
        criterio: PESOS,
        descripcion: 'Straddle en el dinero a ~30 días cubierto con acciones. Se premia que la volatilidad realizada (HV) supere '
            + 'a la implícita pagada (IV), que la cobertura habría funcionado con los movimientos reales recientes, '
            + 'opciones con spread angosto y una acción cada vez más movida. Cada empresa trae su contrato, la cobertura inicial '
            + 'y los precios en los que toca rebalancear.',
        acciones_con_datos: acciones.length,
        finalistas: finalistas.map((a) => a.ticker),
        empresas,
        descartadas,
    };
};