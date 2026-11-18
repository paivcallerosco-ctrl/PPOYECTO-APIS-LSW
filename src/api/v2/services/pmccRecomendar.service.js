// Recomendación PMCC para GET /recomendaciones: las 5 mejores empresas para un PMCC, cada una con su
// LEAPS y su call corto ya escogidos, sin que el usuario mande nada.
// Funciona en tres etapas para gastar pocas llamadas a Alpaca:
//   1. Con las barras diarias de 3 meses (ya descargadas en lote) se ordenan todas las acciones por tendencia y liquidez.
//   2. A las mejores de la etapa 1 se les piden 2 años de precios (el plazo del LEAPS) y se descartan las que
//      no son viables: las que bajaron en esos 2 años o tuvieron una caída de más de 50%.
//   3. Solo a las FINALISTAS viables se les pide la cadena de opciones y se corre el optimizador de PMCC.
// Los pesos son una propuesta del equipo; se cambian aquí.
import { getBroker } from './brokers/index.js';
import { volatilidadRealizada } from '../quant/volatilidad.js';
import { optimizar } from './pmccOptimizar.service.js';
import { r2, r4 } from '../utils/pmcc.utils.js';

const TOP = 5;
const FINALISTAS = 8;
const CONCURRENCIA = 4;     // optimizaciones a la vez (cada una pide 2 cadenas a Alpaca)
const MIN_BARRAS = 50;      // para el promedio de 50 días

// Historial de 2 años (etapa 2)
const REVISAR_2A = 16;           // cuántas de la etapa 1 se revisan con 2 años (de ahí salen las 8 finalistas)
const DIAS_2A = 760;             // días de calendario que se piden a Alpaca (~2 años + margen)
const BARRAS_2A = 504;           // ~2 años de días hábiles
const MIN_BARRAS_2A = 400;       // con menos, la empresa no tiene 2 años de historial completo
const RENDIMIENTO_2A_MIN = 0;    // en 2 años el precio debe haber subido
const CAIDA_MAX_PERMITIDA = -0.50; // la peor caída desde un máximo no puede pasar de -50%

const PESOS = {
    combinacion: 0.35,  // la mejor combinación LEAPS + corto: rendimiento mensual, retorno máximo y colchón
    historia_2a: 0.25,  // 2 años: rendimiento, peor caída y % de días sobre su promedio de 200 días
    tendencia: 0.15,    // qué tan arriba está el precio de su promedio de 50 días (últimos 3 meses)
    leaps_barato: 0.15, // volatilidad real de 2 años menos la IV del LEAPS: positivo = LEAPS barato
    liquidez: 0.10,     // volumen en dólares y spread bid-ask de los contratos
};

const deltaR = (x) => (Number.isFinite(x) ? Number(x.toFixed(3)) : null);
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const usd = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });

// Volatilidad histórica anualizada de los últimos `n` rendimientos (core quant/volatilidad.js).
// Igual que antes: exige al menos 40 rendimientos.
const volatilidadHistorica = (cierres, n = 60) => volatilidadRealizada(cierres, n, 40);

// Etapa 2: comportamiento de los últimos 2 años. null si no hay historial suficiente.
export const metricasHistoria = (barras, spot) => {
    const cierres = (Array.isArray(barras) ? barras : []).map((b) => b.c).filter(Number.isFinite);

    if (cierres.length < MIN_BARRAS_2A || !(spot > 0)) return null;

    // Peor caída: la mayor baja desde el máximo anterior (por ejemplo -0.35 = cayó 35%)
    let maximo = cierres[0];
    let caidaMax = 0;

    for (const c of cierres) {
        if (c > maximo) maximo = c;
        caidaMax = Math.min(caidaMax, c / maximo - 1);
    }

    // % de días con el cierre arriba de su promedio de 200 días
    let suma = cierres.slice(0, 200).reduce((a, b) => a + b, 0);
    let arriba = 0;

    for (let i = 200; i < cierres.length; i++) {
        if (cierres[i] > suma / 200) arriba++;
        suma += cierres[i] - cierres[i - 200];
    }

    return {
        rendimiento_2a: spot / cierres[0] - 1,
        caida_max_2a: caidaMax,
        dias_sobre_sma200: arriba / (cierres.length - 200),
        hv_2a: volatilidadHistorica(cierres, cierres.length - 1),
        dias_con_datos: cierres.length,
    };
};

// Motivo por el que una empresa no es viable con su historial de 2 años (null = sí es viable)
const noViable = (h) => {
    if (!h) return 'No tiene 2 años completos de precios para revisar su comportamiento.';

    if (h.rendimiento_2a <= RENDIMIENTO_2A_MIN) return `En 2 años no subió (cambio de ${pct(h.rendimiento_2a)}).`;

    if (h.caida_max_2a < CAIDA_MAX_PERMITIDA) return `En 2 años llegó a caer ${pct(-h.caida_max_2a)} desde un máximo.`;

    return null;
};

// Etapa 1: métricas de la acción con sus barras diarias
const metricasAccion = (ticker, barras, spot) => {
    if (!Array.isArray(barras) || !(spot > 0)) return null;
    const cierres = barras.map((b) => b.c).filter(Number.isFinite);
    const volumenes = barras.map((b) => b.v).filter(Number.isFinite);

    if (cierres.length < MIN_BARRAS || volumenes.length < 20) return null;
    const sma20 = promedio(cierres.slice(-20));
    const sma50 = promedio(cierres.slice(-50));

    return {
        ticker,
        spot,
        sma20,
        sma50,
        alcista: spot > sma20 && sma20 > sma50,
        tendencia: spot / sma50 - 1,
        hv60: volatilidadHistorica(cierres, 60),
        volumen_dolar_20d: promedio(volumenes.slice(-20)) * spot,
    };
};

// Lugar relativo 0..1 dentro del grupo (1 = el mejor). Los valores nulos quedan al final.
const rango = (items, valor, menosEsMejor = false) => {
    const conValor = items.filter((x) => valor(x) != null);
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

const armarMotivo = (a, mejor, ivLeaps) => {
    const partes = [];
    partes.push(a.alcista
        ? `Tendencia alcista: precio ${pct(a.tendencia)} sobre su promedio de 50 días`
        : `Sin tendencia alcista clara (precio ${pct(a.tendencia)} contra su promedio de 50 días)`);

    if (a.h) partes.push(`en 2 años subió ${pct(a.h.rendimiento_2a)} con una caída máxima de ${pct(a.h.caida_max_2a)}`);

    if (ivLeaps != null && a.h?.hv_2a != null) partes.push(`IV del LEAPS ${pct(ivLeaps)} contra HV de 2 años ${pct(a.h.hv_2a)}`);
    partes.push(`débito de ${usd(mejor.debito_por_contrato)} USD por contrato`);

    return partes.join('; ');
};

/**
 * @param {object} datos  Materia prima compartida por todas las estrategias de /recomendaciones
 * @param {string[]} datos.universo
 * @param {Object<string, number>} datos.spots
 * @param {Object<string, object[]>} datos.barras   barras diarias por ticker (orden cronológico)
 * @param {number|null} datos.poder_compra          poder de compra para opciones; null si no se pudo leer
 * @param {string} [datos.broker]
 */
/* t = ticker ('WMT') · a/b = empresa (b al comparar) · c = candidata
   x, y = comparar puntajes · i = índice (desde 0) · h = historia 2 años
   r... = rango 0 a 1 · res = respuesta del optimizador · mejor = mejor LEAPS + corto */
export const recomendarPMCC = async ({ universo, spots, barras, poder_compra, broker = 'alpaca' }) => {
    // Etapa 1: tendencia y liquidez con barras (sin llamadas extra a Alpaca)
    const acciones = universo.map((t) => metricasAccion(t, barras[t], spots[t])).filter(Boolean);
    // Antes alcista solo ordenaba: una acción claramente bajista podía aparecer como APTA.
    // Requisito explícito de esta estrategia: spot > SMA20 Y SMA20 > SMA50.
    const descartadas = acciones.filter((a) => !a.alcista).map((a) => ({
        ticker: a.ticker,
        motivo: `PMCC requiere tendencia alcista: precio ${r2(a.spot)} > SMA20 ${r2(a.sma20)} > SMA50 ${r2(a.sma50)}; no se cumple.`,
    }));
    const alcistas = acciones.filter((a) => a.alcista);
    const rTend = rango(alcistas, (a) => a.tendencia);
    const rLiq = rango(alcistas, (a) => a.volumen_dolar_20d);

    const ordenadas = [...alcistas]
        .sort((a, b) =>
            Number(b.alcista) - Number(a.alcista) ||
            (0.7 * rTend(b) + 0.3 * rLiq(b)) - (0.7 * rTend(a) + 0.3 * rLiq(a)))
        .slice(0, REVISAR_2A);

    // Etapa 2: 2 años de precios en una sola llamada a Alpaca, solo para las mejores de la etapa 1
    let barras2a = {};
    let errorHistoria = null;

    // Sin empresas alcistas no se consulta el broker: ya están descartadas por el filtro.
    if (ordenadas.length) {
        try {
            barras2a = await getBroker(broker).obtenerBars({
                symbols: ordenadas.map((a) => a.ticker), timeframe: '1Day', limit: BARRAS_2A, dias: DIAS_2A, feed: 'iex',
            }) ?? {};
        } catch (error) {
            errorHistoria = 'No se pudo leer el historial de 2 años en el broker; intenta de nuevo más tarde.';
            console.warn(`recomendarPMCC: no se pudo leer el historial de 2 años: ${error.message}`);
        }
    }

    const finalistas = [];

    for (const a of ordenadas) {
        if (finalistas.length >= FINALISTAS) break;
        a.h = metricasHistoria(barras2a[a.ticker], a.spot);
        const motivo = errorHistoria ?? noViable(a.h);

        if (motivo) descartadas.push({ ticker: a.ticker, motivo });
        else finalistas.push(a);
    }

    // Etapa 3: cadena de opciones y optimizador solo para las finalistas

    const resultados = await enLotes(finalistas, CONCURRENCIA, async (a) => {
        try {
            const res = await optimizar({ ticker: a.ticker, precio_subyacente: a.spot, top: 1, broker });

            return { a, res, mejor: res.mejores[0] };
        } catch (error) {
            descartadas.push({ ticker: a.ticker, motivo: error.output?.payload?.message ?? error.message });

            return null;
        }
    });

    const candidatas = resultados.filter(Boolean).filter(({ a, mejor }) => {
        if (poder_compra != null && mejor.debito_por_contrato > poder_compra) {
            descartadas.push({
                ticker: a.ticker,
                motivo: `El débito (${usd(mejor.debito_por_contrato)} USD) no cabe en el poder de compra (${usd(poder_compra)} USD).`,
            });

            return false;
        }

        return true;
    });

    // Puntaje 0..100 comparando a las candidatas entre sí
    const ivLeaps = (c) => c.mejor.iv_alpaca?.leaps ?? c.mejor.body_para_guardar.volatilidad;
    const barato = (c) => (c.a.h.hv_2a != null && ivLeaps(c) != null ? c.a.h.hv_2a - ivLeaps(c) : null);
    const rRend = rango(candidatas, (c) => c.mejor.metricas.rendimiento_mensual);
    const rRet = rango(candidatas, (c) => c.mejor.metricas.retorno_max);
    const rCol = rango(candidatas, (c) => c.mejor.metricas.colchon);
    const rTendC = rango(candidatas, (c) => c.a.tendencia);
    const rRend2a = rango(candidatas, (c) => c.a.h.rendimiento_2a);
    const rCaida2a = rango(candidatas, (c) => c.a.h.caida_max_2a);   // menos negativa = mejor
    const rSma200 = rango(candidatas, (c) => c.a.h.dias_sobre_sma200);
    const rBarato = rango(candidatas, barato);
    const rVol = rango(candidatas, (c) => c.a.volumen_dolar_20d);
    const rSpread = rango(candidatas, (c) => c.mejor.metricas.spread_promedio, true);

    const empresas = candidatas
        .map((c) => ({
            c,
            puntaje: r2(100 * (
                PESOS.combinacion * (rRend(c) + rRet(c) + rCol(c)) / 3 +
                PESOS.historia_2a * (rRend2a(c) + rCaida2a(c) + rSma200(c)) / 3 +
                PESOS.tendencia * rTendC(c) +
                PESOS.leaps_barato * rBarato(c) +
                PESOS.liquidez * (rVol(c) + rSpread(c)) / 2
            )),
        }))
        .sort((x, y) => y.puntaje - x.puntaje)
        .slice(0, TOP)
        .map(({ c, puntaje }, i) => {
            const { a, res, mejor } = c;

            return {
                lugar: i + 1,
                ticker: a.ticker,
                puntaje,
                precio: r2(a.spot),
                motivo: armarMotivo(a, mejor, ivLeaps(c)),
                contrato: {
                    leaps: {
                        occ: mejor.occ.leaps, strike: mejor.k_leaps, vencimiento: res.venc_leaps,
                        prima: mejor.primas.leaps, delta: deltaR(mejor.delta_alpaca.leaps),
                    },
                    corto: {
                        occ: mejor.occ.corto, strike: mejor.k_short, vencimiento: res.venc_short,
                        prima: mejor.primas.corto, delta: deltaR(mejor.delta_alpaca.corto),
                    },
                    debito_por_contrato: mejor.debito_por_contrato,
                    max_ganancia_por_contrato: mejor.max_ganancia_por_contrato, // alias histórico, estimación de modelo
                    ganancia_pico_teorica_por_contrato: mejor.ganancia_pico_teorica_por_contrato,
                    aviso_modelo: mejor.aviso_modelo,
                    breakeven: mejor.breakeven,
                },
                metricas: {
                    tendencia_vs_sma50: r4(a.tendencia),
                    sma20: r2(a.sma20),
                    sma50: r2(a.sma50),
                    hv60: a.hv60 != null ? r4(a.hv60) : null,
                    rendimiento_2a: r4(a.h.rendimiento_2a),
                    caida_max_2a: r4(a.h.caida_max_2a),
                    dias_sobre_sma200: r4(a.h.dias_sobre_sma200),
                    hv_2a: a.h.hv_2a != null ? r4(a.h.hv_2a) : null,
                    iv_leaps: ivLeaps(c) != null ? r4(ivLeaps(c)) : null,
                    rendimiento_mensual: mejor.metricas.rendimiento_mensual,
                    retorno_max: mejor.metricas.retorno_max,
                    colchon: mejor.metricas.colchon,
                    volumen_dolar_20d: Math.round(a.volumen_dolar_20d),
                    spread_promedio: mejor.metricas.spread_promedio,
                },
                // Listo para POST /estrategias/pmcc y luego /:id/ejecutar
                body_para_guardar: mejor.body_para_guardar,
            };
        });

    return {
        criterio: PESOS,
        descripcion: 'Tendencia alcista (precio sobre sus promedios de 20 y 50 días), comportamiento de los últimos 2 años '
            + '(que haya subido y sin caídas de más de 50%), LEAPS con delta de 0.80 o más '
            + 'y la mejor combinación LEAPS + corto según /estrategias/pmcc/optimizar.',
        acciones_con_datos: acciones.length,
        finalistas: finalistas.map((a) => a.ticker),
        empresas,
        descartadas,
    };
};