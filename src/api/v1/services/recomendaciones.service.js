// GET /recomendaciones: las mejores empresas para cada estrategia, sin parámetros.
// Todas las estrategias comparten la misma materia prima (universo, precios, barras diarias y poder de compra),
// que se descarga una sola vez por actualización. El resultado se guarda en memoria:
//   - cada petición lee la memoria (respuesta instantánea, sin llamadas a Alpaca);
//   - si los datos ya están viejos, se responde con lo guardado y se actualiza en segundo plano;
//   - solo la primera petición después de arrancar el servidor espera el cálculo.
import Etiqueta from '../models/Etiqueta.js';
import { SP500_FALLBACK } from '../utils/sp500.js';
import { getBroker } from './brokers/index.js';
import { recomendarPMCC } from './pmccRecomendar.service.js';
import { recomendarGammaScalping } from './gammaScalpingRecomendar.service.js';
import { recomendarWheel } from './wheelRecomendar.service.js'; // <-- IMPORTAMOS EL NUEVO SERVICIO
import { recomendarRatio } from './ratioRecomendar.service.js';
import { noticiasPorTicker } from './noticias.service.js';

const MINUTO = 60 * 1000;
const VIGENCIA_MERCADO_ABIERTO = 5 * MINUTO;
const VIGENCIA_MERCADO_CERRADO = 60 * MINUTO;
const UNIVERSO_MAX = 60;
const BARRAS_POR_ACCION = 70;   // ~3 meses de días hábiles (promedio de 50 días y HV de 60)
const DIAS_CALENDARIO = 110;    // rango que se le pide a Alpaca para juntar esas barras
const HORAS_NOTICIAS = 72;      // noticias de los últimos 3 días

// Cada estrategia agrega aquí su función: recibe la materia prima y regresa sus empresas.
const ESTRATEGIAS = {
    pmcc: recomendarPMCC,
    gamma_scalping: recomendarGammaScalping,
    wheel: recomendarWheel,
    ratio_backspread: recomendarRatio, // <-- AGREGA ESTO
};

const PENDIENTES = []; // <-- QUITAMOS 'wheel' DE LOS PENDIENTES

let memoria = null;       // último resultado calculado
let enCurso = null;       // promesa de la actualización que está corriendo, para no lanzar dos a la vez
let ultimoError = null;

// Horario regular de la bolsa de Nueva York: lunes a viernes de 9:30 a 16:00 (no considera días festivos)
export const mercadoAbierto = (ahora = new Date()) => {
    const partes = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(ahora).map((p) => [p.type, p.value])
    );

    if (['Sat', 'Sun'].includes(partes.weekday)) return false;
    const minutos = Number(partes.hour) * 60 + Number(partes.minute);

    return minutos >= 9 * 60 + 30 && minutos < 16 * 60;
};

// Mismo universo que /analisis/preseleccion: la etiqueta "sp500_universo" o la lista de respaldo
const cargarUniverso = async () => {
    try {
        const etiqueta = await Etiqueta.findOne({ clave: 'sp500_universo' }).lean();

        if (etiqueta && Array.isArray(etiqueta.valor) && etiqueta.valor.length > 0) {
            return etiqueta.valor.slice(0, UNIVERSO_MAX).map((t) => String(t).trim().toUpperCase());
        }
    } catch { /* sin Mongo: lista de respaldo */ }

    return SP500_FALLBACK.slice(0, UNIVERSO_MAX);
};

const calcular = async () => {
    const inicio = Date.now();
    const broker = getBroker('alpaca');
    const universo = await cargarUniverso();

    const [spots, barras, cuenta, noticias] = await Promise.all([
        broker.obtenerSpot(universo),
        broker.obtenerBars({ symbols: universo, timeframe: '1Day', limit: BARRAS_POR_ACCION, dias: DIAS_CALENDARIO, feed: 'iex' }),
        broker.obtenerCuenta().catch((error) => {
            console.warn(`recomendaciones: no se pudo leer la cuenta, se omite el filtro de capital: ${error.message}`);
            return null;
        }),
        // Si fallan las noticias se recomienda igual, sin ellas (noticiasPorTicker regresa null)
        noticiasPorTicker(universo, HORAS_NOTICIAS),
    ]);

    const poderCompra = cuenta ? Number(cuenta.options_buying_power ?? cuenta.buying_power) : null;
    // noticias: { TICKER: { nivel, eventos, tono, titulares } } o null. Cada estrategia decide cómo usarlas
    // con efectoEnEstrategia() de noticias.service.js
    const datos = { universo, spots, barras, poder_compra: Number.isFinite(poderCompra) ? poderCompra : null, noticias };

    const resultado = {};

    for (const [nombre, recomendar] of Object.entries(ESTRATEGIAS)) {
        try {
            resultado[nombre] = await recomendar(datos);
        } catch (error) {
            console.error(`recomendaciones: falló ${nombre}`, error);
            resultado[nombre] = { empresas: [], error: 'No se pudo calcular esta estrategia; revisa la consola del servidor.' };
        }
    }

    const abierto = mercadoAbierto();
    const ahora = Date.now();

    return {
        actualizado_en: new Date(ahora).toISOString(),
        mercado_abierto: abierto,
        proxima_actualizacion: new Date(ahora + (abierto ? VIGENCIA_MERCADO_ABIERTO : VIGENCIA_MERCADO_CERRADO)).toISOString(),
        segundos_de_calculo: Number(((ahora - inicio) / 1000).toFixed(1)),
        fuente_datos: {
            acciones: 'Alpaca, feed IEX (plan gratuito: una sola bolsa)',
            opciones: 'Alpaca, feed indicative (plan gratuito: precios estimados, no cotizaciones OPRA)',
            noticias: noticias
                ? `Alpaca (Benzinga), últimas ${HORAS_NOTICIAS} h, clasificadas por palabras clave`
                : 'No disponibles en esta actualización: se recomendó sin noticias',
        },
        // Empresas del universo con noticias fuertes ahora mismo
        noticias_relevantes: noticias
            ? Object.entries(noticias)
                .filter(([, r]) => r.nivel === 'ALTO')
                .map(([ticker, r]) => ({ ticker, eventos: r.eventos, tono: r.tono, titular: r.titulares[0]?.titular ?? null }))
            : [],
        universo: universo.length,
        poder_compra: datos.poder_compra,
        ...resultado,
        pendientes: PENDIENTES,
    };
};

const actualizar = () => {
    if (!enCurso) {
        enCurso = calcular()
            .then((r) => {
                memoria = r;
                ultimoError = null;
                return r;
            })
            .catch((error) => { ultimoError = error; throw error; })
            .finally(() => { enCurso = null; });
    }

    return enCurso;
};

export const obtenerRecomendaciones = async ({ refrescar = false } = {}) => {
    // Primera vez (o refresco pedido): hay que esperar el cálculo
    if (!memoria || refrescar) return { ...(await actualizar()), desde_memoria: false };

    const vencida = Date.now() >= new Date(memoria.proxima_actualizacion).getTime();

    if (vencida) {
        actualizar().catch((error) => console.warn(`recomendaciones: falló la actualización en segundo plano: ${error.message}`));
    }

    return {
        ...memoria,
        desde_memoria: true,
        actualizando: Boolean(enCurso),
        ...(ultimoError && { aviso: `La última actualización falló; se muestran los datos de ${memoria.actualizado_en}.` }),
    };
};