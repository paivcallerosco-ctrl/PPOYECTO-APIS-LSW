// Recomendación PMCC para GET /recomendaciones: las 5 mejores empresas para un PMCC, cada una con su
// LEAPS y su call corto ya escogidos, sin que el usuario mande nada.
// Funciona en dos etapas para gastar pocas llamadas a Alpaca:
//   1. Con las barras diarias (ya descargadas en lote) se ordenan todas las acciones por tendencia y liquidez.
//   2. Solo a las FINALISTAS se les pide la cadena de opciones y se corre el optimizador de PMCC.
// Los pesos son una propuesta del equipo; se cambian aquí.
import { optimizar } from './pmccOptimizar.service.js';

const TOP = 5;
const FINALISTAS = 8;
const CONCURRENCIA = 4;     // optimizaciones a la vez (cada una pide 2 cadenas a Alpaca)
const MIN_BARRAS = 50;      // para el promedio de 50 días

const PESOS = {
    combinacion: 0.40,  // la mejor combinación LEAPS + corto: rendimiento mensual, retorno máximo y colchón
    tendencia: 0.30,    // qué tan arriba está el precio de su promedio de 50 días
    leaps_barato: 0.20, // volatilidad real (HV 60 días) menos la IV del LEAPS: positivo = LEAPS barato
    liquidez: 0.10,     // volumen en dólares y spread bid-ask de los contratos
};

const r4 = (x) => Number(Number(x).toFixed(4));
const r2 = (x) => Number(Number(x).toFixed(2));
const deltaR = (x) => (Number.isFinite(x) ? Number(x.toFixed(3)) : null);
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const promedio = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const usd = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });

// Volatilidad histórica anualizada de los últimos `n` rendimientos diarios (logarítmicos)
const volatilidadHistorica = (cierres, n = 60) => {
    const c = cierres.slice(-(n + 1));

    if (c.length < 41) return null;
    const rend = [];

    for (let i = 1; i < c.length; i++) rend.push(Math.log(c[i] / c[i - 1]));
    const m = promedio(rend);
    const varianza = rend.reduce((a, x) => a + (x - m) ** 2, 0) / (rend.length - 1);

    return Math.sqrt(varianza * 252);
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

    if (ivLeaps != null && a.hv60 != null) partes.push(`IV del LEAPS ${pct(ivLeaps)} contra HV ${pct(a.hv60)}`);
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
export const recomendarPMCC = async ({ universo, spots, barras, poder_compra, broker = 'alpaca' }) => {
    // Etapa 1: tendencia y liquidez con barras (sin llamadas extra a Alpaca)
    const acciones = universo.map((t) => metricasAccion(t, barras[t], spots[t])).filter(Boolean);
    const rTend = rango(acciones, (a) => a.tendencia);
    const rLiq = rango(acciones, (a) => a.volumen_dolar_20d);

    const finalistas = [...acciones]
        .sort((a, b) =>
            Number(b.alcista) - Number(a.alcista) ||
            (0.7 * rTend(b) + 0.3 * rLiq(b)) - (0.7 * rTend(a) + 0.3 * rLiq(a)))
        .slice(0, FINALISTAS);

    // Etapa 2: cadena de opciones y optimizador solo para las finalistas
    const descartadas = [];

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
    const barato = (c) => (c.a.hv60 != null && ivLeaps(c) != null ? c.a.hv60 - ivLeaps(c) : null);
    const rRend = rango(candidatas, (c) => c.mejor.metricas.rendimiento_mensual);
    const rRet = rango(candidatas, (c) => c.mejor.metricas.retorno_max);
    const rCol = rango(candidatas, (c) => c.mejor.metricas.colchon);
    const rTendC = rango(candidatas, (c) => c.a.tendencia);
    const rBarato = rango(candidatas, barato);
    const rVol = rango(candidatas, (c) => c.a.volumen_dolar_20d);
    const rSpread = rango(candidatas, (c) => c.mejor.metricas.spread_promedio, true);

    const empresas = candidatas
        .map((c) => ({
            c,
            puntaje: r2(100 * (
                PESOS.combinacion * (rRend(c) + rRet(c) + rCol(c)) / 3 +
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
                    max_ganancia_por_contrato: mejor.max_ganancia_por_contrato,
                    breakeven: mejor.breakeven,
                },
                metricas: {
                    tendencia_vs_sma50: r4(a.tendencia),
                    sma20: r2(a.sma20),
                    sma50: r2(a.sma50),
                    hv60: a.hv60 != null ? r4(a.hv60) : null,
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
        descripcion: 'Tendencia alcista (precio sobre sus promedios de 20 y 50 días), LEAPS con delta de 0.80 o más '
            + 'y la mejor combinación LEAPS + corto según /estrategias/pmcc/optimizar.',
        acciones_con_datos: acciones.length,
        finalistas: finalistas.map((a) => a.ticker),
        empresas,
        descartadas,
    };
};
