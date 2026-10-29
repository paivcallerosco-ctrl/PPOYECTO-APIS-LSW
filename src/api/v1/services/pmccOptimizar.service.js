// Optimizador PMCC: prueba combinaciones LEAPS (Δ ~0.80) × call corto (Δ ~0.30) con la cadena real,
// analiza cada una con el mismo motor de /pmcc/analizar y regresa las mejores ordenadas por puntaje.
import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import { leerOCC, construirOCC } from '../utils/occ.js';
import { analizar } from './pmcc.service.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const TOP_DEFAULT = 5;
const TOP_MAX = 20;

// Filtros de candidatos (se pueden cambiar desde el body en "filtros")
const FILTROS_DEFAULT = {
    leaps_delta_min: 0.70,
    leaps_delta_max: 0.95,
    leaps_delta_objetivo: 0.80,
    corto_delta_min: 0.15,
    corto_delta_max: 0.40,
    corto_delta_objetivo: 0.30,
    spread_max: 0.15,        // (ask - bid) / mid
    max_leaps: 6,
    max_cortos: 8,
};

// Peso de cada métrica en el puntaje (suman 1)
const PESOS = {
    rendimiento_mensual: 0.35, // prima del corto / débito, llevado a 30 días
    retorno_max: 0.25,         // ganancia máxima / débito
    colchon: 0.20,             // (ancho - débito) / débito: qué tan holgada está la regla de seguridad
    breakeven: 0.10,           // distancia del breakeven al spot (menos es mejor)
    liquidez: 0.10,            // spread bid-ask promedio (menos es mejor)
};

const presente = (v) => v !== undefined && v !== null && v !== '';
const r4 = (x) => Number(Number(x).toFixed(4));

const fechaValida = (f, campo) => {
    if (!presente(f) || !/^\d{4}-\d{2}-\d{2}$/.test(String(f))) {
        throw boom.badRequest(`${campo} es obligatorio con formato YYYY-MM-DD.`);
    }

    return String(f);
};

const mid = (c) => (Number(c.bid) + Number(c.ask)) / 2;
const spreadRel = (c) => (Number(c.ask) - Number(c.bid)) / mid(c);

// Contratos CALL de un vencimiento: de Alpaca, o del body (contratos_short / contratos_leaps) para pruebas sin mercado
const cargarCalls = async ({ broker, ticker, vencimiento, manuales }) => {
    if (Array.isArray(manuales)) {
        return manuales.map((c) => ({
            occ: construirOCC({ ticker, fecha_vencimiento: vencimiento, tipo: 'CALL', strike: c.strike }),
            strike: Number(c.strike),
            fecha_vencimiento: vencimiento,
            bid: Number(c.bid), ask: Number(c.ask),
            delta: c.delta != null ? Number(c.delta) : null,
            iv: c.iv != null ? Number(c.iv) : null,
        }));
    }

    const crudo = await getBroker(broker).obtenerCadena(ticker, { vencimiento, tipo: 'CALL' });
    const snapshots = crudo?.snapshots ?? crudo ?? {};
    const out = [];

    for (const [occ, snap] of Object.entries(snapshots)) {
        let meta;

        try { meta = leerOCC(occ); } catch { continue; }

        if (meta.tipo !== 'CALL' || meta.fecha_vencimiento !== vencimiento) continue;
        out.push({
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid: snap?.latestQuote?.bp ?? null,
            ask: snap?.latestQuote?.ap ?? null,
            delta: snap?.greeks?.delta ?? null,
            iv: snap?.impliedVolatility ?? null,
        });
    }

    return out;
};

// Solo contratos con precio real y delta, ordenados por cercanía a la delta objetivo
const candidatos = (contratos, { min, max, objetivo, spreadMax, limite, filtroExtra = () => true }) =>
    contratos
        .filter((c) => c.bid > 0 && c.ask > 0 && c.ask >= c.bid && c.delta != null)
        .filter((c) => c.delta >= min && c.delta <= max && spreadRel(c) <= spreadMax)
        .filter(filtroExtra)
        .sort((a, b) => Math.abs(a.delta - objetivo) - Math.abs(b.delta - objetivo))
        .slice(0, limite);

// Normaliza a 0..1 dentro del grupo de combinaciones válidas (invertir = menos es mejor)
const normalizar = (valores, invertir = false) => {
    const min = Math.min(...valores);
    const max = Math.max(...valores);

    return valores.map((v) => {
        const n = max === min ? 1 : (v - min) / (max - min);

        return invertir ? 1 - n : n;
    });
};

export const optimizar = async (body = {}) => {
    if (!presente(body.ticker)) throw boom.badRequest('ticker es obligatorio.');
    const ticker = String(body.ticker).trim().toUpperCase();
    const vencShort = fechaValida(body.venc_short, 'venc_short');
    const vencLeaps = fechaValida(body.venc_leaps, 'venc_leaps');

    if (vencLeaps <= vencShort) throw boom.badRequest('venc_leaps debe ser posterior a venc_short.');
    const broker = body.broker || 'alpaca';
    const top = Math.min(Math.max(Number(body.top) || TOP_DEFAULT, 1), TOP_MAX);
    const r = Number(body.tasa_libre_riesgo ?? 0.05);
    const f = { ...FILTROS_DEFAULT, ...body.filtros };

    let spot = presente(body.precio_subyacente) ? Number(body.precio_subyacente) : null;

    if (spot == null) {
        const spots = await getBroker(broker).obtenerSpot([ticker]);
        spot = spots[ticker] ?? null;
    }

    if (!(spot > 0)) throw boom.badGateway('No se pudo obtener el precio del subyacente; mándalo en precio_subyacente.');

    const [callsShort, callsLeaps] = await Promise.all([
        cargarCalls({ broker, ticker, vencimiento: vencShort, manuales: body.contratos_short }),
        cargarCalls({ broker, ticker, vencimiento: vencLeaps, manuales: body.contratos_leaps }),
    ]);

    const leaps = candidatos(callsLeaps, {
        min: f.leaps_delta_min, max: f.leaps_delta_max, objetivo: f.leaps_delta_objetivo,
        spreadMax: f.spread_max, limite: f.max_leaps,
        filtroExtra: (c) => c.strike < spot, // el LEAPS debe estar dentro del dinero
    });

    const cortos = candidatos(callsShort, {
        min: f.corto_delta_min, max: f.corto_delta_max, objetivo: f.corto_delta_objetivo,
        spreadMax: f.spread_max, limite: f.max_cortos,
        filtroExtra: (c) => c.strike > spot, // el corto debe estar fuera del dinero
    });

    const resumenDatos = {
        contratos_short: callsShort.length,
        contratos_leaps: callsLeaps.length,
        candidatos_leaps: leaps.length,
        candidatos_cortos: cortos.length,
    };

    if (!leaps.length || !cortos.length) {
        throw boom.badData(
            'No hay candidatos con precio y delta en esos vencimientos (¿mercado cerrado o vencimiento sin contratos?).',
            resumenDatos
        );
    }

    const dteShort = Math.max((new Date(vencShort).getTime() - Date.now()) / MS_POR_DIA, 1);
    const validas = [];
    const descartadas = [];

    for (const L of leaps) {
        for (const C of cortos) {
            if (C.strike <= L.strike) continue;

            const entrada = {
                ticker,
                precio_subyacente: spot,
                k_leaps: L.strike,
                k_short: C.strike,
                fecha_leaps: vencLeaps,
                fecha_short: vencShort,
                prima_leaps: r4(mid(L)),
                prima_short: r4(mid(C)),
                volatilidad: r4(L.iv ?? 0.30),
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
                    analisis: a.analisis,
                    metricas: {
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
        venc_short: vencShort,
        venc_leaps: vencLeaps,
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
            max_ganancia_por_contrato: v.analisis.por_contrato.max_ganancia,
            breakeven: v.analisis.breakevens,
            metricas: v.metricas,
            delta_alpaca: v.delta_alpaca,
            // Listo para mandarlo tal cual a POST /estrategias/pmcc y luego ejecutar
            body_para_guardar: v.entrada,
        })),
        descartadas: descartadas.slice(0, 10),
    };
};
