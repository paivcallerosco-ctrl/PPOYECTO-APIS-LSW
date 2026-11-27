// =====================================================================================================
// ARCHIVO: services/pmccOptimizar.service.js  →  OPTIMIZADOR DEL PMCC (BUSCA LA MEJOR PAREJA LEAPS + CALL CORTA)
// QUÉ HACE: prueba hasta 6 LEAPS (delta ≈ 0.80) × 8 calls cortas (delta ≈ 0.30) de la cadena real, analiza cada pareja
//   con el mismo motor de /pmcc/analizar y las ordena por un puntaje de 0 a 100.
// RECORDATORIO PMCC: compras una call LEAPS (vence en > 1 año, muy en el dinero) que hace de "acciones baratas"
//   y vendes calls cortas cada mes para cobrar prima. Regla de seguridad: ancho de strikes > débito pagado.
// =====================================================================================================
// Optimizador PMCC: prueba combinaciones LEAPS (Δ ~0.80) × call corto (Δ ~0.30) con la cadena real,
// analiza cada una con el mismo motor de /pmcc/analizar y regresa las mejores ordenadas por puntaje.
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker } from '../services/brokers/index.js'; // cadena completa (precio teórico si falta cotización)
import { construirOCC } from '../utils/occ.js';
import { analizar } from './pmcc.service.js';
import {
    POR_DEFECTO, DELTA_MIN_LEAPS, VENTANA_CORTO, DELTA_CORTO, SPREAD_MAX,
    presente, r4, mid, spreadRel, conPrecio, diasHasta, fechaEnDias, snapshotsDe, leerCalls, candidatos,
} from '../utils/pmcc.utils.js';

const TOP_DEFAULT = 5;
const TOP_MAX = 20;

// Si no mandan fechas, se escoge el vencimiento disponible más cercano al objetivo dentro de estas ventanas (días).
// La del corto (30-45 días) está en pmcc.utils.js porque también la usa rolar.
// LEAPS: vencimiento entre 365 y 900 días, objetivo 365 [Práctica]: LEAPS = "Long-term Equity AnticiPation Securities", > 1 año.
const VENTANA_LEAPS = { desde: 365, hasta: 900, objetivo: 365 };
// Ventana AMPLIA del corto, solo para cuando el optimizador escoge la fecha solo [Equipo]: muchas acciones solo tienen
// vencimientos MENSUALES y hay semanas en que ninguno cae entre 30 y 45 días (ej. 26-nov: 18-dic = 22 d y 15-ene = 50 d),
// y el PMCC no encontraba nada. Primero se busca en VENTANA_CORTO (30-45); si no hay fecha con precio, en 21-60 días,
// la más cercana a 35. El rol de la call corta (pmcc.service.js) sigue usando VENTANA_CORTO sin cambios.
const VENTANA_CORTO_AMPLIA = { desde: 21, hasta: 60, objetivo: VENTANA_CORTO.objetivo };

// Filtros de candidatos (se pueden cambiar desde el body en "filtros")
// FILTROS [Práctica / Equipo]: LEAPS delta 0.80 (mín. de pmcc.utils.js, máx. 0.95; arriba de 0.95 es casi como comprar acciones caras);
//   call corta delta ≈ 0.30 (ver pmcc.utils.js); spread máx. (ask − bid)/mid; 6 × 8 = hasta 48 parejas.
const FILTROS_DEFAULT = {
    leaps_delta_min: DELTA_MIN_LEAPS,
    leaps_delta_max: 0.95,
    leaps_delta_objetivo: 0.80,
    corto_delta_min: DELTA_CORTO.min,
    corto_delta_max: DELTA_CORTO.max,
    corto_delta_objetivo: DELTA_CORTO.objetivo,
    spread_max: SPREAD_MAX,  // (ask - bid) / mid
    max_leaps: 6,
    max_cortos: 8,
};

// Peso de cada métrica en el puntaje (suman 1)
// PESOS [Equipo] (suman 1.00 → el puntaje queda de 0 a 100):
//   35 % rendimiento mensual, 25 % retorno máximo, 20 % colchón de la regla de seguridad, 10 % breakeven cerca, 10 % liquidez.
const PESOS = {
    rendimiento_mensual: 0.35, // prima del corto / débito, llevado a 30 días
    retorno_max: 0.25,         // ganancia máxima / débito
    colchon: 0.20,             // (ancho - débito) / débito: qué tan holgada está la regla de seguridad
    breakeven: 0.10,           // distancia del breakeven al spot (menos es mejor)
    liquidez: 0.10,            // spread bid-ask promedio (menos es mejor)
};

const fechaValida = (f, campo) => {
    if (!presente(f) || !/^\d{4}-\d{2}-\d{2}$/.test(String(f))) {
        throw boom.badRequest(`${campo} es obligatorio con formato YYYY-MM-DD.`);
    }

    return String(f);
};

// Contratos CALL de un vencimiento: de Alpaca, o del body (contratos_short / contratos_leaps) para pruebas sin mercado.
// Con `vencimiento` pide esa fecha; con `ventana` pide el rango de días y se queda con la fecha que tenga contratos
// con precio y esté más cerca del objetivo. Regresa { fecha, contratos }.
// cargarCalls: si no dan fecha, busca dentro de la ventana la fecha con contratos con precio más cercana al objetivo.
const cargarCalls = async ({ broker, ticker, vencimiento, ventana, manuales, amplia = null }) => {
    if (Array.isArray(manuales)) {
        return {
            fecha: vencimiento,
            contratos: manuales.map((c) => ({
                occ: construirOCC({ ticker, fecha_vencimiento: vencimiento, tipo: 'CALL', strike: c.strike }),
                strike: Number(c.strike),
                fecha_vencimiento: vencimiento,
                bid: Number(c.bid), ask: Number(c.ask),
                delta: c.delta != null ? Number(c.delta) : null,
                iv: c.iv != null ? Number(c.iv) : null,
            })),
        };
    }

    const filtros = vencimiento
        ? { vencimiento, tipo: 'CALL' }
        : { vencimiento_desde: fechaEnDias(ventana.desde), vencimiento_hasta: fechaEnDias(ventana.hasta), tipo: 'CALL' };

    const crudo = await getBroker(broker).obtenerCadena(ticker, filtros);
    const todos = leerCalls(snapshotsDe(crudo), vencimiento);

    if (vencimiento) return { fecha: vencimiento, contratos: todos };

    const fechas = [...new Set(todos.flatMap((c) => (conPrecio(c) ? [c.fecha_vencimiento] : [])))]
        .sort((a, b) => Math.abs(diasHasta(a) - ventana.objetivo) - Math.abs(diasHasta(b) - ventana.objetivo));

    // Sin fechas con precio en la ventana normal: se intenta la amplia (solo si se pidió)
    if (!fechas.length && amplia) return cargarCalls({ broker, ticker, ventana: amplia });
    if (!fechas.length) return { fecha: null, contratos: [], alternativas: [] };

    // alternativas = las demás fechas con precio (de la más cercana al objetivo a la más lejana), por si en la primera
    // ningún contrato pasa delta y spread
    const alternativas = fechas.map((f) => ({ fecha: f, contratos: todos.filter((c) => c.fecha_vencimiento === f) }));
    return { fecha: fechas[0], contratos: alternativas[0].contratos, alternativas };
};

// Normaliza a 0..1 dentro del grupo de combinaciones válidas (invertir = menos es mejor)
// normalizar (min-max): n = (v − mín) / (máx − mín) → 0 al peor, 1 al mejor. invertir = 1 − n (cuando "menos es mejor").
//   EJEMPLO: rendimientos 2 %, 3 %, 5 % → 0, 0.33, 1.
const normalizar = (valores, invertir = false) => {
    const min = Math.min(...valores);
    const max = Math.max(...valores);

    return valores.map((v) => {
        const n = max === min ? 1 : (v - min) / (max - min);

        return invertir ? 1 - n : n;
    });
};

// optimizar: valida, consigue precio y cadenas, filtra candidatos y prueba todas las parejas.
export const optimizar = async (body = {}) => {
    if (!presente(body.ticker)) throw boom.badRequest('ticker es obligatorio.');
    const ticker = String(body.ticker).trim().toUpperCase();
    // Fechas opcionales: si faltan, se escogen solas (corto a 30-45 días, LEAPS a más de 1 año).
    // Con cadenas manuales sí son obligatorias, porque no hay de dónde escogerlas.
    const manual = Array.isArray(body.contratos_short) || Array.isArray(body.contratos_leaps);
    const vencShort = presente(body.venc_short) || manual ? fechaValida(body.venc_short, 'venc_short') : null;
    const vencLeaps = presente(body.venc_leaps) || manual ? fechaValida(body.venc_leaps, 'venc_leaps') : null;

    if (vencShort && vencLeaps && vencLeaps <= vencShort) throw boom.badRequest('venc_leaps debe ser posterior a venc_short.');
    const broker = body.broker || 'alpaca';
    const top = Math.min(Math.max(Number(body.top) || TOP_DEFAULT, 1), TOP_MAX);
    const r = Number(body.tasa_libre_riesgo ?? POR_DEFECTO.tasa);
    const f = { ...FILTROS_DEFAULT, ...body.filtros };

    let spot = presente(body.precio_subyacente) ? Number(body.precio_subyacente) : null;

    if (spot == null) {
        const spots = await getBroker(broker).obtenerSpot([ticker]);
        spot = spots[ticker] ?? null;
    }

    if (!(spot > 0)) throw boom.badGateway('No se pudo obtener el precio del subyacente; mándalo en precio_subyacente.');

    const [cadenaShort, cadenaLeaps] = await Promise.all([
        cargarCalls({ broker, ticker, vencimiento: vencShort, ventana: VENTANA_CORTO, manuales: body.contratos_short, amplia: VENTANA_CORTO_AMPLIA }),
        cargarCalls({ broker, ticker, vencimiento: vencLeaps, ventana: VENTANA_LEAPS, manuales: body.contratos_leaps }),
    ]);

    const filtrarLeaps = (calls) => candidatos(calls, {
        min: f.leaps_delta_min, max: f.leaps_delta_max, objetivo: f.leaps_delta_objetivo,
        spreadMax: f.spread_max, limite: f.max_leaps,
        filtroExtra: (c) => c.strike < spot, // el LEAPS debe estar dentro del dinero
    });
    const filtrarCortos = (calls) => candidatos(calls, {
        min: f.corto_delta_min, max: f.corto_delta_max, objetivo: f.corto_delta_objetivo,
        spreadMax: f.spread_max, limite: f.max_cortos,
        filtroExtra: (c) => c.strike > spot, // el corto debe estar fuera del dinero
    });
    // Con fechas automáticas: si en la fecha más cercana al objetivo ningún contrato pasa delta y spread, se prueba la
    // siguiente fecha con precio (antes se rendía con la primera y el PMCC salía vacío con el mercado cerrado).
    const primeraQueSirve = (cadena, filtrar) => {
        for (const alt of cadena.alternativas ?? []) {
            const c = filtrar(alt.contratos);
            if (c.length) return { fecha: alt.fecha, contratos: alt.contratos, cand: c };
        }
        return { fecha: cadena.fecha, contratos: cadena.contratos, cand: filtrar(cadena.contratos) };
    };
    const elegidaShort = primeraQueSirve(cadenaShort, filtrarCortos);
    const elegidaLeaps = primeraQueSirve(cadenaLeaps, filtrarLeaps);

    const callsShort = elegidaShort.contratos;
    const callsLeaps = elegidaLeaps.contratos;
    const fechaShort = elegidaShort.fecha;
    const fechaLeaps = elegidaLeaps.fecha;
    const leaps = elegidaLeaps.cand;
    const cortos = elegidaShort.cand;

    const resumenDatos = {
        venc_short: fechaShort,
        venc_leaps: fechaLeaps,
        fechas_automaticas: !vencShort || !vencLeaps,
        contratos_short: callsShort.length,
        contratos_leaps: callsLeaps.length,
        candidatos_leaps: leaps.length,
        candidatos_cortos: cortos.length,
    };

    if (!leaps.length || !cortos.length) {
        throw boom.badData(
            !fechaShort || !fechaLeaps
                ? 'No hay vencimientos con precio en las ventanas automáticas (corto a 21-60 días, LEAPS a más de 1 año); ¿mercado cerrado?'
                : 'No hay candidatos con precio y delta en esos vencimientos (¿mercado cerrado o vencimiento sin contratos?).',
            resumenDatos
        );
    }

    // dteShort = días al vencimiento de la call corta (mínimo 1 para no dividir entre 0).
    const dteShort = Math.max(diasHasta(fechaShort), 1);
    const validas = [];
    const descartadas = [];

    for (const L of leaps) {
        for (const C of cortos) {
            // La call corta debe tener strike MAYOR que la LEAPS (si no, te pueden ejercer con pérdida).
            if (C.strike <= L.strike) continue;

            const entrada = {
                ticker,
                precio_subyacente: spot,
                k_leaps: L.strike,
                k_short: C.strike,
                fecha_leaps: fechaLeaps,
                fecha_short: fechaShort,
                prima_leaps: r4(mid(L)),
                prima_short: r4(mid(C)),
                volatilidad: r4(L.iv ?? POR_DEFECTO.volatilidad),
                tasa_libre_riesgo: r,
            };

            try {
                const a = analizar(entrada);
                const deb = a.analisis.debito_neto;
                const be = a.analisis.breakevens;
                validas.push({
                    entrada,
                    occ: { leaps: L.occ, corto: C.occ },
                    delta_alpaca: { leaps: L.delta, corto: C.delta },
                    iv_alpaca: { leaps: L.iv, corto: C.iv },
                    analisis: a.analisis,
                    metricas: {
                        // MÉTRICAS por pareja (deb = débito neto pagado):
                        //   rendimiento mensual = (prima corta / débito) × (30 / días de la corta)   → lo lleva a 30 días para comparar.
                        //   retorno máximo      = ganancia máxima / débito.
                        //   colchón             = (ancho − débito) / débito   (ancho = strike corto − strike LEAPS; > 0 = cumple la regla).
                        //   breakeven vs spot   = (breakeven − precio) / precio.
                        //   spread promedio     = promedio de (ask − bid)/mid de las dos patas.
                        // EJEMPLO: prima corta 2.00, débito 40, 30 días → 2/40 × 1 = 5 % mensual.
                        rendimiento_mensual: r4((entrada.prima_short / deb) * (30 / dteShort)),
                        retorno_max: r4(a.analisis.max_ganancia / deb),
                        colchon: r4(a.analisis.margen_ancho_debito / deb),
                        breakeven_vs_spot: be != null ? r4((be - spot) / spot) : null,
                        spread_promedio: r4((spreadRel(L) + spreadRel(C)) / 2),
                        delta_neta: a.analisis.griegas_netas.delta,
                    },
                });
            } catch (error) {
                descartadas.push({ k_leaps: L.strike, k_short: C.strike, motivo: error.message });
            }
        }
    }

    if (!validas.length) {
        throw boom.badData('Ninguna combinación cumple la regla ancho > débito.', { ...resumenDatos, descartadas });
    }

    // Puntaje 0..100
    // Puntaje = 100 × (0.35·rendimiento + 0.25·retorno + 0.20·colchón + 0.10·breakeven + 0.10·liquidez), cada uno normalizado 0..1.
    const m = (k) => validas.map((v) => v.metricas[k] ?? 0);
    const nRend = normalizar(m('rendimiento_mensual'));
    const nRet = normalizar(m('retorno_max'));
    const nCol = normalizar(m('colchon'));
    const nBe = normalizar(validas.map((v) => Math.abs(v.metricas.breakeven_vs_spot ?? 1)), true);
    const nLiq = normalizar(m('spread_promedio'), true);
    validas.forEach((v, i) => {
        v.puntaje = r4(100 * (
            PESOS.rendimiento_mensual * nRend[i] +
            PESOS.retorno_max * nRet[i] +
            PESOS.colchon * nCol[i] +
            PESOS.breakeven * nBe[i] +
            PESOS.liquidez * nLiq[i]
        ));
    });
    validas.sort((a, b) => b.puntaje - a.puntaje);

    return {
        ticker,
        precio_subyacente: spot,
        venc_short: fechaShort,
        venc_leaps: fechaLeaps,
        criterio: PESOS,
        datos: { ...resumenDatos, combinaciones_validas: validas.length, combinaciones_descartadas: descartadas.length },
        mejores: validas.slice(0, top).map((v, i) => ({
            lugar: i + 1,
            puntaje: v.puntaje,
            k_leaps: v.entrada.k_leaps,
            k_short: v.entrada.k_short,
            occ: v.occ,
            primas: { leaps: v.entrada.prima_leaps, corto: v.entrada.prima_short },
            debito_por_contrato: v.analisis.por_contrato.debito_neto,
            max_ganancia_por_contrato: v.analisis.por_contrato.max_ganancia, // alias para compatibilidad
            ganancia_pico_teorica_por_contrato: v.analisis.por_contrato.ganancia_pico_teorica,
            aviso_modelo: v.analisis.advertencia_resultado,
            breakeven: v.analisis.breakevens,
            metricas: v.metricas,
            delta_alpaca: v.delta_alpaca,
            iv_alpaca: v.iv_alpaca,
            // Listo para mandarlo tal cual a POST /estrategias/pmcc y luego ejecutar
            body_para_guardar: v.entrada,
        })),
        descartadas: descartadas.slice(0, 10),
    };
};
