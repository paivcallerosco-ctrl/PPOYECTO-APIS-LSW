// =====================================================================================================
// ARCHIVO: services/recomendaciones.service.js  →  ORQUESTADOR DE RECOMENDACIONES (LAS 4 ESTRATEGIAS)
// QUÉ HACE: baja UNA vez los datos comunes (universo, precios, velas, poder de compra, noticias, técnico) y se los pasa
//   a los 4 recomendadores: wheelRecomendar, pmccRecomendar, ratioRecomendar y gammaScalpingRecomendar.
// POR QUÉ: si cada estrategia bajara sus datos, serían 4 veces más llamadas a Alpaca (y el límite es por minuto).
// MEMORIA: el resultado se guarda; se responde al instante y se recalcula en segundo plano cuando ya está viejo.
// =====================================================================================================
// GET /recomendaciones: las mejores empresas para cada estrategia. Tres modos de uso:
//   1. LIBRE       (sin parámetros)         → las 5 mejores empresas de cada estrategia.
//   2. ESTRATEGIA  (?estrategia=wheel)      → las 5 mejores empresas de UNA estrategia (mismo cálculo, filtrado).
//   3. EMPRESA     (?ticker=NVDA)           → qué estrategias le quedan a UNA empresa y por qué las demás no.
// Todas las estrategias comparten la misma materia prima (universo, precios, barras diarias, poder de compra y
// noticias), que se descarga una sola vez por actualización. El resultado se guarda en memoria:
//   - cada petición lee la memoria (respuesta instantánea, sin llamadas a Alpaca);
//   - si los datos ya están viejos, se responde con lo guardado y se actualiza en segundo plano;
//   - solo la primera petición después de arrancar el servidor espera el cálculo.
// El modo EMPRESA usa los MISMOS recomendadores con un universo de una sola empresa (no se duplica lógica).
// Universo (las empresas que se revisan): el automático de universo.service.js (las 500 acciones con opciones más
// negociadas en Alpaca, se rearma cada 24 h); si no hay, la etiqueta "sp500_universo" o la lista fija de respaldo.
import boom from '@hapi/boom';
import Etiqueta from '../models/Etiqueta.js';
import { SP500_FALLBACK } from '../utils/sp500.js';
import { obtenerUniversoAuto } from './universo.service.js';
import { etiquetaBroker, getBrokerDatos as getBroker } from './brokers/index.js'; // datos completos + respaldo de Alpaca
import { obtenerContexto, conContexto } from '../../../middlewares/contexto.middleware.js';
import config from '../../../config/config.js';
import { recomendarPMCC } from './pmccRecomendar.service.js';
import { recomendarGammaScalping } from './gammaScalpingRecomendar.service.js';
import { recomendarWheel } from './wheelRecomendar.service.js';
import { recomendarRatio } from './ratioRecomendar.service.js';
import { noticiasPorTicker, efectoEnEstrategia } from './noticias.service.js';
import { analizarTecnico, efectoTecnicoEnEstrategia } from '../quant/resumenTecnico.js';
import { BARRAS_INDICADORES, DIAS_CALENDARIO_INDICADORES } from '../quant/parametrosIndicadores.js';
import { precalentarEmpresas, tickersDelPanel } from './precalentarEmpresas.service.js';

// VIGENCIA [Equipo]: con mercado abierto los datos sirven 5 minutos (los precios se mueven); con mercado cerrado, 60 minutos.
const MINUTO = 60 * 1000;
const VIGENCIA_MERCADO_ABIERTO = 5 * MINUTO;
const VIGENCIA_MERCADO_CERRADO = 60 * MINUTO;
// UNIVERSO_MAX 60 = tope de la lista manual; POR_LOTE 100 = tickers por petición (para que la URL no sea gigante);
//   noticias de 72 h (3 días); se recuerdan hasta 50 empresas del modo EMPRESA.
const UNIVERSO_MAX = 60;        // tope de la lista manual (etiqueta "sp500_universo"); el automático trae hasta 500
const POR_LOTE = 100;           // empresas por llamada de precios y de noticias (para que la URL no sea enorme)
// Las 4 estrategias reciben el mismo historial que GET /indicadores, evitando EMAs/MACD/ADX diferentes.
const HORAS_NOTICIAS = 72;      // noticias de los últimos 3 días
const EMPRESAS_EN_MEMORIA = 50; // resultados del modo EMPRESA que se guardan (los más viejos se borran)

// Cada estrategia agrega aquí su función: recibe la materia prima y regresa sus empresas.
// ESTRATEGIAS: nombre → función recomendadora. ALIAS: otros nombres que acepta ?estrategia= (ej. "the_wheel" → wheel).
const ESTRATEGIAS = {
    pmcc: recomendarPMCC,
    gamma_scalping: recomendarGammaScalping,
    wheel: recomendarWheel,
    ratio_backspread: recomendarRatio,
};

// Nombres alternativos que acepta ?estrategia=
const ALIAS = {
    gamma: 'gamma_scalping',
    ratio: 'ratio_backspread',
    backspread: 'ratio_backspread',
    ratio_spread: 'ratio_backspread',
    the_wheel: 'wheel',
};

const PENDIENTES = [];

// La memoria va POR BROKER (cabecera x-broker): lo calculado con Alpaca no se le muestra a quien pidió Webull.
const brokerPedido = () => String(obtenerContexto().broker ?? 'alpaca').trim().toLowerCase() || 'alpaca';
// Una memoria POR BROKER (cabecera x-broker): lo calculado con Alpaca no se le muestra a quien pidió Webull.
const memorias = new Map(); // broker → { memoria, enCurso, ultimoError }
const memoriaDe = (broker = brokerPedido()) => {
    if (!memorias.has(broker)) memorias.set(broker, { memoria: null, enCurso: null, ultimoError: null });
    return memorias.get(broker);
};
const memoriaEmpresas = new Map(); // ticker → { resultado, expira } del modo EMPRESA

const presente = (v) => v !== undefined && v !== null && v !== '';

// Horario regular de la bolsa de Nueva York: lunes a viernes de 9:30 a 16:00 (no considera días festivos)
// mercadoAbierto: convierte la hora a Nueva York y revisa lunes a viernes, 9:30 (9 × 60 + 30 = 570 min) a 16:00 (960 min).
//   No considera días festivos.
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

const vigencia = () => (mercadoAbierto() ? VIGENCIA_MERCADO_ABIERTO : VIGENCIA_MERCADO_CERRADO);

// Empresas a revisar, en este orden:
//   1. el universo automático (Alpaca: acciones con opciones más negociadas);
//   2. si no hay, la etiqueta manual "sp500_universo" (mismo universo que /analisis/preseleccion);
//   3. si tampoco, la lista fija de respaldo (utils/sp500.js).
// Regresa { tickers, fuente, actualizado_en }.
// cargarUniverso: 1) universo automático (500 de Alpaca), 2) etiqueta "sp500_universo", 3) lista fija de utils/sp500.js.
const cargarUniverso = async () => {
    const auto = await obtenerUniversoAuto();
    if (auto?.tickers?.length) {
        return {
            tickers: auto.tickers,
            fuente: 'automatico',
            actualizado_en: auto.actualizado_en ? new Date(auto.actualizado_en).toISOString() : null,
        };
    }

    try {
        const etiqueta = await Etiqueta.findOne({ clave: 'sp500_universo' }).lean();

        if (etiqueta && Array.isArray(etiqueta.valor) && etiqueta.valor.length > 0) {
            return {
                tickers: etiqueta.valor.slice(0, UNIVERSO_MAX).map((t) => String(t).trim().toUpperCase()),
                fuente: 'etiqueta_sp500_universo',
                actualizado_en: null,
            };
        }
    } catch { /* sin Mongo: lista de respaldo */ }

    return { tickers: SP500_FALLBACK.slice(0, UNIVERSO_MAX), fuente: 'lista_fija', actualizado_en: null };
};

// Parte una lista en grupos de n
const enLotes = (lista, n = POR_LOTE) => {
    const grupos = [];
    for (let i = 0; i < lista.length; i += n) grupos.push(lista.slice(i, i + n));
    return grupos;
};

// Precios en lotes: un lote que falla se omite; si fallan todos, se lanza el primer error (como antes)
// precios: de 100 en 100. Si un lote falla se omite; solo si fallan TODOS se lanza el error.
const precios = async (broker, universo) => {
    const salida = {};
    let primerError = null;
    let fallidos = 0;
    const grupos = enLotes(universo);
    for (const grupo of grupos) {
        try {
            Object.assign(salida, await broker.obtenerSpot(grupo));
        } catch (error) {
            primerError ??= error;
            fallidos++;
            console.warn(`recomendaciones: falló un lote de precios, se omite: ${error.message}`);
        }
    }
    if (grupos.length && fallidos === grupos.length) throw primerError;
    return salida;
};

// Noticias en lotes (cada lote trae hasta 300 noticias; con todas juntas, las empresas chicas se quedarían sin ninguna).
// noticiasPorTicker regresa null si falla: si fallan todos los lotes, null (se recomienda sin noticias).
const noticiasEnLotes = async (universo) => {
    let salida = null;
    for (const grupo of enLotes(universo)) {
        const r = await noticiasPorTicker(grupo, HORAS_NOTICIAS, brokerPedido());
        if (r) salida = { ...(salida ?? {}), ...r };
    }
    return salida;
};

// Materia prima común a todas las estrategias, para la lista de tickers que se pida (universo o una empresa)
// descargarDatos: TODO en paralelo (Promise.all): precios, velas, cuenta y noticias. Luego el técnico de cada empresa
//   con esas mismas velas (no se vuelven a pedir).
const descargarDatos = async (universo) => {
    const broker = getBroker('alpaca');

    const [spots, barras, cuenta, noticias] = await Promise.all([
        precios(broker, universo),
        broker.obtenerBars({ symbols: universo, timeframe: '1Day', limit: BARRAS_INDICADORES, dias: DIAS_CALENDARIO_INDICADORES, feed: 'iex' }),
        broker.obtenerCuenta().catch((error) => {
            console.warn(`recomendaciones: no se pudo leer la cuenta, se omite el filtro de capital: ${error.message}`);
            return null;
        }),
        // Si fallan las noticias se recomienda igual, sin ellas (noticiasPorTicker regresa null)
        noticiasEnLotes(universo),
    ]);

    // poder de compra para opciones (options_buying_power) o, si no viene, el poder de compra general.
    const poderCompra = cuenta ? Number(cuenta.options_buying_power ?? cuenta.buying_power) : null;
    // Indicadores técnicos de cada empresa con las mismas barras (sin llamar otra vez a Alpaca)
    const tecnico = Object.fromEntries(universo.map((t) => [t, analizarTecnico(barras?.[t] ?? [])]));
    // noticias: { TICKER: { nivel, eventos, tono, titulares } } o null; tecnico: { TICKER: { sesgo, puntaje, ... } }.
    // Cada estrategia decide cómo usarlos con efectoEnEstrategia() (noticias) y efectoTecnicoEnEstrategia() (técnico)
    return {
        universo, spots, barras,
        broker: brokerPedido(),
        poder_compra: Number.isFinite(poderCompra) ? poderCompra : null,
        noticias, tecnico,
    };
};

const fuenteDatos = (noticias) => {
    const original = etiquetaBroker();
    const esAlpaca = original === 'Alpaca';
    const b = original === 'Webull' && config.WEBULL_SIMULADO ? 'Webull SIMULADO (datos de prueba)' : original;
    const respaldos = obtenerContexto().datosRespaldo ?? [];
    return {
    acciones: esAlpaca ? 'Alpaca, feed IEX (plan gratuito: una sola bolsa)'
        : respaldos.includes('precios') ? `${b}, con respaldo de Alpaca para cotizaciones faltantes`
        : `${b}, precios de sus datos de mercado`,
    opciones: esAlpaca ? 'Alpaca, feed indicative (plan gratuito: precios estimados, no cotizaciones OPRA)'
        : respaldos.includes('opciones') ? `${b}, con respaldo de Alpaca para cadenas faltantes`
        : `${b}, cadena de opciones de sus datos de mercado`,
    noticias: noticias
        ? `Alpaca (fuente original indicada en cada titular), últimas ${HORAS_NOTICIAS} h, clasificadas por palabras clave`
        : 'No disponibles en esta actualización: se recomendó sin noticias',
    tecnico: `RSI 14, MACD 12/26/9, EMA 20, ADX 14 y Bollinger 20/2 con hasta ${BARRAS_INDICADORES} barras diarias de ${respaldos.includes('velas') ? `${b} y Alpaca (respaldo para las faltantes)` : b}; el cierre de la última barra no es necesariamente el precio spot`,
    // Contratos que llegaron sin bid/ask o sin griegas (mercado cerrado, plan sin datos de opciones): precio teórico
    ...(obtenerContexto().datosRespaldo?.length ? {
        respaldo_alpaca: `${b} no regresó ${obtenerContexto().datosRespaldo.join(', ')}: para analizar se usaron los datos de Alpaca. `
            + `Las órdenes sí van a ${b}.`,
    } : {}),
    ...(obtenerContexto().preciosEstimados ? {
        precios_teoricos: `${obtenerContexto().preciosEstimados} contratos sin cotización del broker se valuaron con Black-Scholes `
            + '(IV de la cadena o volatilidad histórica). Revisa el precio en horario de mercado antes de mandar la orden.',
    } : {}),
    };
};

// CAPITAL [Equipo]: las recomendaciones NO se filtran con el poder de compra de la cuenta.
// El proyecto es compartido y cada quien tiene su .env con SU cuenta paper de Alpaca (unos con $700 de poder de compra
// para opciones, otros con $300,000): si se filtrara con eso, a uno le salen empresas y a otro nada, con el mismo
// mercado. Por eso a los recomendadores se les pasa poder_compra = null (ya saben no filtrar con null) y, después, a
// cada empresa recomendada se le dice cuánto capital pide y si cabe en TU cuenta (cabe_en_poder_compra + aviso_capital).
// Las órdenes siguen protegidas: si no te alcanza, el broker la rechaza al ejecutar.
// capitalRequerido: Wheel → colateral del put; PMCC y Gamma → débito por contrato; Ratio/Backspread no lo trae (null).
export const capitalRequerido = (empresa) => {
    const c = empresa?.colateral ?? empresa?.contrato?.debito_por_contrato ?? empresa?.debito_por_contrato ?? null;
    return Number.isFinite(Number(c)) && c !== null ? Number(c) : null;
};

const usdTexto = (x) => `$${Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

// Agrega a cada empresa: capital_requerido, cabe_en_poder_compra (true/false; null si no se sabe) y aviso_capital.
export const anotarCapital = (resultado, poderCompra) => {
    if (!resultado || !Array.isArray(resultado.empresas)) return resultado;
    const anotar = (e) => {
        const capital = capitalRequerido(e);
        const cabe = capital == null || poderCompra == null ? null : capital <= poderCompra;
        return {
            ...e,
            capital_requerido: capital,
            cabe_en_poder_compra: cabe,
            ...(cabe === false ? {
                aviso_capital: `Pide ${usdTexto(capital)} y tu cuenta tiene ${usdTexto(poderCompra)} de poder de compra para opciones: `
                    + 'el broker rechazaría la orden. Libera dinero (cancela órdenes abiertas) o usa una cuenta con más saldo.',
            } : {}),
        };
    };
    return {
        ...resultado,
        empresas: resultado.empresas.map(anotar),
        ...(resultado.por_variante ? {
            por_variante: Object.fromEntries(Object.entries(resultado.por_variante).map(([v, xs]) => [v, (xs ?? []).map(anotar)])),
        } : {}),
    };
};

// Corre un recomendador sin que el error de una estrategia tumbe a las demás
// correr: si una estrategia truena, las demás siguen (su error se reporta aparte).
const correr = async (nombre, datos) => {
    try {
        // Sin filtro de capital (ver CAPITAL arriba); el poder de compra real solo se usa para anotar
        const resultado = await ESTRATEGIAS[nombre]({ ...datos, poder_compra: null });
        return anotarCapital(resultado, datos.poder_compra);
    } catch (error) {
        console.error(`recomendaciones: falló ${nombre}`, error);
        return { empresas: [], descartadas: [], error: 'No se pudo calcular esta estrategia; revisa la consola del servidor.' };
    }
};

// ---------- Modo LIBRE (y ESTRATEGIA, que lo filtra) ----------

// calcular (modo LIBRE): descarga una vez y corre las 4 estrategias; mide cuánto tardó.
const calcular = async () => {
    const inicio = Date.now();
    const { tickers: universo, fuente: fuenteUniverso, actualizado_en: universoActualizado } = await cargarUniverso();
    const datos = await descargarDatos(universo);

    const resultado = {};
    for (const nombre of Object.keys(ESTRATEGIAS)) resultado[nombre] = await correr(nombre, datos);

    const ahora = Date.now();

    return {
        actualizado_en: new Date(ahora).toISOString(),
        mercado_abierto: mercadoAbierto(),
        proxima_actualizacion: new Date(ahora + vigencia()).toISOString(),
        segundos_de_calculo: Number(((ahora - inicio) / 1000).toFixed(1)),
        broker: datos.broker,
        fuente_noticias: datos.noticias ? 'alpaca' : null,
        fuente_datos: fuenteDatos(datos.noticias),
        // Empresas del universo con noticias fuertes ahora mismo
        noticias_relevantes: datos.noticias
            ? Object.entries(datos.noticias)
                .filter(([, r]) => r.nivel === 'ALTO')
                .map(([ticker, r]) => ({ ticker, eventos: r.eventos, tono: r.tono, titular: r.titulares[0]?.titular ?? null }))
            : [],
        universo: universo.length,
        // De dónde salió la lista de empresas: automatico (Alpaca), etiqueta_sp500_universo o lista_fija
        universo_fuente: fuenteUniverso,
        universo_actualizado_en: universoActualizado,
        poder_compra: datos.poder_compra,
        criterio_capital: 'Las recomendaciones no dependen del dinero de la cuenta (cada quien tiene la suya); '
            + 'cada empresa dice cuánto capital pide (capital_requerido) y si cabe en tu poder de compra (cabe_en_poder_compra).',
        ...resultado,
        pendientes: PENDIENTES,
    };
};

const actualizar = () => {
    const m = memoriaDe();
    if (!m.enCurso) {
        m.enCurso = calcular()
            .then((r) => {
                m.memoria = r;
                m.ultimoError = null;
                return r;
            })
            .catch((error) => { m.ultimoError = error; throw error; })
            .finally(() => { m.enCurso = null; });
    }

    return m.enCurso;
};

// ---------- Precalentado (para que nadie espere el primer cálculo de ~1 minuto) ----------
// Al arrancar el servidor se calculan las recomendaciones de Alpaca en segundo plano, y mientras alguien las haya
// pedido en los últimos USO_RECIENTE_MS se vuelven a calcular solas cuando vencen (5 min con mercado abierto, 60 min
// cerrado). Así, al abrir Mercado, la respuesta sale de memoria al instante. Si nadie las usa, no se gastan peticiones.
const USO_RECIENTE_MS = 30 * MINUTO;
let ultimoUso = 0;
let reloj = null;
export const precalentarRecomendaciones = () => {
    if (reloj) return;
    // Además de las recomendaciones, deja listos los datos de las empresas que va a calificar el panel de Mercado
    // (precalentarEmpresas.service.js): al abrir Mercado salen de memoria en vez de esperar turno con Alpaca.
    const enSegundoPlano = () => conContexto({ broker: 'alpaca' }, () => actualizar())
        .then((r) => precalentarEmpresas(tickersDelPanel(r)))
        .then((p) => console.log(`recomendaciones: listas en memoria (${p.empresas} empresas precalentadas, ${p.peticiones} consultas, ${p.fallas} fallidas)`))
        .catch((error) => console.warn(`recomendaciones: falló el precalentado: ${error.message}`));
    ultimoUso = Date.now();
    enSegundoPlano();
    reloj = setInterval(() => {
        const m = memorias.get('alpaca');
        const vencida = !m?.memoria || Date.now() >= new Date(m.memoria.proxima_actualizacion).getTime();
        if (vencida && !m?.enCurso && Date.now() - ultimoUso < USO_RECIENTE_MS) enSegundoPlano();
    }, MINUTO);
    reloj.unref?.();
};

// obtenerLibre: primera vez o ?refrescar=true → espera el cálculo; si ya hay memoria vencida → responde lo guardado y recalcula atrás.
const obtenerLibre = async (refrescar) => {
    ultimoUso = Date.now();
    // Primera vez (o refresco pedido): hay que esperar el cálculo
    const m = memoriaDe();
    if (!m.memoria || refrescar) return { ...(await actualizar()), desde_memoria: false };
    const { memoria } = m;

    const vencida = Date.now() >= new Date(memoria.proxima_actualizacion).getTime();

    if (vencida) {
        actualizar().catch((error) => console.warn(`recomendaciones: falló la actualización en segundo plano: ${error.message}`));
    }

    return {
        ...memoria,
        desde_memoria: true,
        actualizando: Boolean(m.enCurso),
        ...(m.ultimoError && { aviso: `La última actualización falló; se muestran los datos de ${memoria.actualizado_en}.` }),
    };
};

// ---------- Modo EMPRESA ----------

// En modo EMPRESA solo hay una empresa: el puntaje y el lugar (que comparan contra otras) no aplican
const sinRanking = ({ puntaje, lugar, ...resto }) => resto;

// Variante de ratio/backspread de la empresa: la del detalle si quedó apta; si no, la que dice el motivo del
// descarte ("BACKSPREAD: ..." o "RATIO: ..."). Sin pista, RATIO.
const varianteRatio = (detalle, motivos) => {
    const deDetalle = detalle?.[0]?.variante;
    if (deDetalle) return String(deDetalle).toUpperCase();
    return motivos.some((m) => /^BACKSPREAD\b/i.test(m)) ? 'BACKSPREAD' : 'RATIO';
};

// Efecto de las noticias para la estrategia; en ratio/backspread depende de la variante
const efectoNoticias = (nombre, resumen, detalle, motivos = []) => {
    if (!resumen) return null;
    if (nombre !== 'ratio_backspread') return efectoEnEstrategia(resumen, nombre);
    return efectoEnEstrategia(resumen, varianteRatio(detalle, motivos) === 'BACKSPREAD' ? 'backspread' : 'ratio');
};

// evaluarEmpresa (modo EMPRESA): los MISMOS recomendadores con un universo de una sola empresa → qué estrategias le quedan y por qué no las otras.
const evaluarEmpresa = async (ticker, nombres) => {
    const inicio = Date.now();
    const datos = await descargarDatos([ticker]);

    if (!(Number(datos.spots?.[ticker]) > 0)) {
        throw boom.notFound(`${etiquetaBroker()} no tiene precio para ${ticker}: revisa que el ticker exista y cotice en EE.UU.`);
    }

    const resumenNoticias = datos.noticias?.[ticker] ?? null;
    const tecnico = datos.tecnico?.[ticker] ?? null;
    // Cotización (spot) y último cierre de la serie tienen distintos instantes de referencia.
    // Mantenerlos separados: mezclar el spot con la serie alteraría RSI, MACD, EMA, ADX y Bollinger.
    const spot = Number(datos.spots[ticker]);
    const cierre = Number(tecnico?.precio);
    const comparacionPrecios = Number.isFinite(cierre) && cierre > 0
        ? {
            cotizacion_spot: spot,
            cierre_ultima_barra: tecnico.precio,
            fecha_ultima_barra: tecnico.fecha_ultima_barra,
            // diferencia % = (precio en vivo / último cierre − 1) × 100. Se muestra aparte para no mezclar el precio en vivo con las velas.
            diferencia_spot_vs_cierre_pct: Number(((spot / cierre - 1) * 100).toFixed(2)),
            nota: 'El spot y el cierre de la última barra diaria pueden corresponder a horas distintas. '
                + 'Los indicadores usan solo la serie de barras, no el spot.',
        }
        : null;
    // ratio y backspread no usan el técnico (dependen de la volatilidad, no de la dirección)
    const efectoTecnico = (nombre) => efectoTecnicoEnEstrategia(tecnico, nombre === 'ratio_backspread' ? 'ratio' : nombre);
    const aptas = [];
    const noAptas = [];

    for (const nombre of nombres) {
        const r = await correr(nombre, datos);
        const detalle = (r.empresas ?? []).filter((e) => e.ticker === ticker).map(sinRanking);

        if (detalle.length) {
            aptas.push({
                estrategia: nombre, detalle,
                noticias: efectoNoticias(nombre, resumenNoticias, detalle),
                tecnico: efectoTecnico(nombre),
            });
            continue;
        }

        const motivos = (r.descartadas ?? [])
            .filter((d) => d.ticker === ticker)
            .map((d) => d.motivo ?? d.razon)
            .filter(Boolean);
        noAptas.push({
            estrategia: nombre,
            motivos: motivos.length ? motivos : [r.error ?? 'No cumplió los criterios de esta estrategia.'],
            noticias: efectoNoticias(nombre, resumenNoticias, detalle, motivos),
            tecnico: efectoTecnico(nombre),
        });
    }

    // Primero las estrategias que noticias y técnico favorecen (producto de factores), luego el orden del catálogo
    // Orden: primero las estrategias que noticias y técnico favorecen (factor = factor noticias × factor técnico).
    const factor = (x) => (x.noticias?.factor ?? 1) * (x.tecnico?.factor ?? 1);
    aptas.sort((a, b) => factor(b) - factor(a));

    const ahora = Date.now();

    return {
        modo: 'EMPRESA',
        ticker,
        actualizado_en: new Date(ahora).toISOString(),
        mercado_abierto: mercadoAbierto(),
        proxima_actualizacion: new Date(ahora + vigencia()).toISOString(),
        segundos_de_calculo: Number(((ahora - inicio) / 1000).toFixed(1)),
        broker: datos.broker,
        fuente_noticias: datos.noticias ? 'alpaca' : null,
        fuente_datos: fuenteDatos(datos.noticias),
        precio: datos.spots[ticker],
        poder_compra: datos.poder_compra,
        noticias: resumenNoticias
            ? { nivel: resumenNoticias.nivel, eventos: resumenNoticias.eventos, tono: resumenNoticias.tono, titulares: resumenNoticias.titulares }
            : null,
        tecnico: tecnico && {
            sesgo: tecnico.sesgo, puntaje: tecnico.puntaje, fuerza_tendencia: tecnico.fuerza_tendencia,
            indicadores: tecnico.indicadores, aportes: tecnico.aportes, degradado: tecnico.degradado, evidencia: tecnico.evidencia,
            cierre_ultima_barra: tecnico.precio, fecha_ultima_barra: tecnico.fecha_ultima_barra,
            barras_usadas: tecnico.barras_usadas, comparacion_precios: comparacionPrecios,
        },
        resumen: {
            aptas: aptas.map((a) => a.estrategia),
            no_aptas: noAptas.map((n) => n.estrategia),
        },
        estrategias_aptas: aptas,
        estrategias_no_aptas: noAptas,
        nota: 'Se usan los mismos criterios que el modo LIBRE, pero solo con esta empresa. El puntaje no aplica '
            + '(no hay otras empresas contra las cuales comparar). Información educativa, no es recomendación de inversión.',
    };
};

const obtenerEmpresa = async (ticker, nombres, refrescar) => {
    const clave = `${brokerPedido()}|${ticker}|${nombres.join(',')}`;
    const guardado = memoriaEmpresas.get(clave);

    if (!refrescar && guardado && Date.now() < guardado.expira) {
        return { ...guardado.resultado, desde_memoria: true };
    }

    const resultado = await evaluarEmpresa(ticker, nombres);
    memoriaEmpresas.delete(clave);
    memoriaEmpresas.set(clave, { resultado, expira: new Date(resultado.proxima_actualizacion).getTime() });
    // Se conservan solo las más recientes (un Map recuerda el orden de inserción)
    while (memoriaEmpresas.size > EMPRESAS_EN_MEMORIA) memoriaEmpresas.delete(memoriaEmpresas.keys().next().value);

    return { ...resultado, desde_memoria: false };
};

// ---------- Entrada única de los 3 modos ----------

const normalizarEstrategia = (valor) => {
    const texto = String(valor).trim().toLowerCase().replace(/[\s-]+/g, '_');
    const nombre = ALIAS[texto] ?? texto;
    if (!ESTRATEGIAS[nombre]) {
        throw boom.badRequest(`estrategia debe ser una de: ${Object.keys(ESTRATEGIAS).join(', ')}.`);
    }
    return nombre;
};

const normalizarTicker = (valor) => {
    const ticker = String(valor).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');
    return ticker;
};

// obtenerRecomendaciones: entrada única de los 3 modos (?ticker= → EMPRESA; ?estrategia= → filtra; nada → LIBRE).
export const obtenerRecomendaciones = async ({ refrescar = false, estrategia, ticker } = {}) => {
    const nombre = presente(estrategia) ? normalizarEstrategia(estrategia) : null;

    // Modo 3: EMPRESA (opcionalmente solo una estrategia)
    if (presente(ticker)) {
        return obtenerEmpresa(normalizarTicker(ticker), nombre ? [nombre] : Object.keys(ESTRATEGIAS), refrescar);
    }

    const libre = await obtenerLibre(refrescar);

    // Modo 1: LIBRE
    if (!nombre) return { modo: 'LIBRE', ...libre };

    // Modo 2: ESTRATEGIA → el mismo resultado del modo LIBRE, solo con esa estrategia
    const comun = Object.fromEntries(Object.entries(libre).filter(([clave]) => !ESTRATEGIAS[clave]));
    return { modo: 'ESTRATEGIA', estrategia: nombre, ...comun, [nombre]: libre[nombre] };
};
