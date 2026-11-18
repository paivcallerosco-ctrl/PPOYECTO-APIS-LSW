// =====================================================================================================
// ARCHIVO: services/universo.service.js  →  UNIVERSO AUTOMÁTICO (LAS 500 ACCIONES QUE SE REVISAN)
// QUÉ HACE: arma sola la lista de empresas que revisan las estrategias, como un embudo:
//   todas las de Alpaca con opciones → quita OTC, fondos y tickers raros → quita precio < $5 → top 500 por volumen en dólares.
// POR QUÉ: antes era una lista fija de 30; así siempre están las más negociadas (más líquidas = spreads más chicos).
// =====================================================================================================
// Universo automático de las recomendaciones: las empresas que revisan las 4 estrategias.
// Antes era una lista fija (utils/sp500.js, 30 empresas). Ahora se arma sola con un embudo:
//   1. Alpaca regresa TODAS las acciones activas con opciones (miles).
//   2. Se quitan las que no sirven: OTC, no operables, ETFs/fondos y tickers raros.
//   3. Se piden precio y volumen en dólares (en lotes) y se quitan las de menos de PRECIO_MINIMO.
//   4. Se ordenan por volumen en dólares (las más negociadas primero) y se quedan las TAMANO_UNIVERSO primeras.
// La lista se arma una vez al día y se guarda en Mongo (etiqueta "universo_auto"), así sobrevive a un reinicio.
// También se guarda el nombre de cada empresa (etiqueta "universo_auto_nombres"), que usa el mapa del Mercado.
// Si Alpaca falla se usa la última lista guardada; si no hay ninguna, recomendaciones.service.js usa la de respaldo.
import Etiqueta from '../models/Etiqueta.js';
import * as alpacaUniverso from './brokers/alpaca.universo.js';
import { limpiarNombre } from './empresas.service.js';

// NÚMEROS [Equipo]: 500 empresas (≈ el tamaño del S&P 500); precio mínimo $5 (las "penny stocks" tienen opciones sin mercado);
//   se rearma cada 24 h; si falla, no se reintenta antes de 30 min.
export const TAMANO_UNIVERSO = 500;           // empresas que revisan las estrategias
export const CLAVE_ETIQUETA = 'universo_auto';
const CLAVE_NOMBRES = 'universo_auto_nombres';
const PRECIO_MINIMO = 5;                      // las acciones de centavos tienen opciones casi sin mercado
const VIGENCIA_MS = 24 * 60 * 60 * 1000;      // la lista se arma una vez al día
const REINTENTO_MS = 30 * 60 * 1000;          // si falló, no se vuelve a intentar antes de 30 minutos
// BOLSAS: solo bolsas grandes de EE.UU. (sin OTC). TICKER_VALIDO: 1 a 5 letras y opcional ".B" (fuera warrants y units).
const BOLSAS = new Set(['NYSE', 'NASDAQ', 'ARCA', 'AMEX', 'BATS']); // sin OTC
const TICKER_VALIDO = /^[A-Z]{1,5}(\.[A-Z])?$/;                    // AAPL, BRK.B (fuera warrants, units, etc.)
// ETFs y fondos: no son empresas (y los apalancados tienen un comportamiento muy distinto)
// ES_FONDO: si el nombre dice ETF, Fund, iShares, 2X, 3X... es un fondo, no una empresa → se quita.
const ES_FONDO = /\b(ETFs?|ETNs?|ETPs?|Fund|Index|Trust Units?)\b|iShares|ProShares|Direxion|SPDR|Invesco QQQ|Vanguard|GraniteShares|Leveraged|2X|3X/i;

let memoria = null;   // { tickers, nombres: { TICKER: nombre }, actualizado_en (ms), revisadas, fuente }
let enCurso = null;   // promesa del armado en curso (para no armarlo dos veces a la vez)
let ultimoFallo = 0;

/** Pasos 2 a 4 del embudo con datos ya descargados (función pura, se prueba sin Alpaca). */
// elegirEmpresas (función pura): filtra → ordena por volumen en dólares de mayor a menor → toma los primeros 500.
export const elegirEmpresas = (activos, volumenes, tamano = TAMANO_UNIVERSO) => {
    const candidatas = (activos ?? []).filter((a) => a.tradable
        && BOLSAS.has(a.exchange)
        && TICKER_VALIDO.test(a.symbol)
        && !ES_FONDO.test(a.name ?? ''));
    return candidatas
        .map((a) => ({ ticker: a.symbol, ...(volumenes?.[a.symbol] ?? {}) }))
        .filter((x) => Number(x.precio) >= PRECIO_MINIMO && Number(x.volumen_usd) > 0)
        .sort((a, b) => b.volumen_usd - a.volumen_usd)
        .slice(0, tamano)
        .map((x) => x.ticker);
};

// Pasos 1 a 4: descarga de Alpaca y elige
const armar = async () => {
    const activos = await alpacaUniverso.obtenerActivosConOpciones();
    const candidatas = activos.filter((a) => a.tradable && BOLSAS.has(a.exchange) && TICKER_VALIDO.test(a.symbol) && !ES_FONDO.test(a.name ?? ''));
    const volumenes = await alpacaUniverso.obtenerVolumenes(candidatas.map((a) => a.symbol));
    const tickers = elegirEmpresas(candidatas, volumenes);
    // Si Alpaca regresó casi nada (respuesta rara), no se reemplaza la lista buena que ya había
    // Si Alpaca regresó menos de 50 útiles, algo raro pasó: se conserva la lista buena anterior.
    if (tickers.length < 50) throw new Error(`Alpaca solo regresó ${tickers.length} empresas útiles.`);
    const nombreDe = new Map(candidatas.map((a) => [a.symbol, limpiarNombre(a.name)]));
    const nombres = Object.fromEntries(tickers.map((t) => [t, nombreDe.get(t) || t]));
    return { tickers, nombres, actualizado_en: Date.now(), revisadas: activos.length, fuente: 'alpaca' };
};

// Guarda la lista en Mongo; si Mongo no responde, se queda solo en memoria
const guardar = async (lista) => {
    try {
        await Etiqueta.findOneAndUpdate(
            { clave: CLAVE_ETIQUETA },
            { $set: {
                valor: lista.tickers,
                descripcion: `Universo automático de recomendaciones: las ${lista.tickers.length} acciones con opciones más negociadas `
                    + `(de ${lista.revisadas} revisadas en Alpaca). Se rearma solo cada 24 h.`,
            } },
            { upsert: true }
        );
        await Etiqueta.findOneAndUpdate(
            { clave: CLAVE_NOMBRES },
            { $set: { valor: lista.nombres ?? {}, descripcion: 'Nombre de cada empresa del universo automático (de Alpaca). Se rearma solo cada 24 h.' } },
            { upsert: true }
        );
    } catch (error) {
        console.warn(`universo: no se pudo guardar en Mongo, queda solo en memoria: ${error.message}`);
    }
};

// Última lista guardada en Mongo (por si el servidor se reinició)
const leerGuardada = async () => {
    try {
        const e = await Etiqueta.findOne({ clave: CLAVE_ETIQUETA }).lean();
        if (Array.isArray(e?.valor) && e.valor.length > 0) {
            const fecha = new Date(e.updatedAt ?? 0).getTime();
            const n = await Etiqueta.findOne({ clave: CLAVE_NOMBRES }).lean().catch(() => null);
            const nombres = n?.valor && typeof n.valor === 'object' && !Array.isArray(n.valor) ? n.valor : {};
            return { tickers: e.valor.map((t) => String(t).trim().toUpperCase()), nombres, actualizado_en: fecha, revisadas: null, fuente: 'mongo' };
        }
    } catch { /* sin Mongo */ }
    return null;
};

const rearmar = () => {
    if (!enCurso) {
        enCurso = armar()
            .then(async (lista) => { memoria = lista; await guardar(lista); return lista; })
            .catch((error) => {
                ultimoFallo = Date.now();
                console.warn(`universo: no se pudo armar con Alpaca, se usa la última lista: ${error.message}`);
                return null;
            })
            .finally(() => { enCurso = null; });
    }
    return enCurso;
};

/**
 * Lista de empresas para las recomendaciones, o null si no hay ninguna (ni de Alpaca ni guardada).
 * - Lista vigente (menos de 24 h): se regresa al instante.
 * - Lista vieja: se regresa la vieja y se rearma en segundo plano (no hace esperar a nadie).
 * - Sin lista: se espera el primer armado (solo pasa la primera vez).
 */
// obtenerUniversoAuto: lista vigente → al instante; lista vieja → la regresa y rearma en segundo plano; sin lista → espera la primera.
export const obtenerUniversoAuto = async () => {
    memoria ??= await leerGuardada();
    const puedeReintentar = Date.now() - ultimoFallo >= REINTENTO_MS;

    if (!memoria) return puedeReintentar ? rearmar() : null;

    if (Date.now() - memoria.actualizado_en >= VIGENCIA_MS && puedeReintentar) {
        rearmar(); // en segundo plano: rearmar() nunca lanza error
    }
    return memoria;
};

// Solo para las pruebas: olvida la lista en memoria
export const reiniciarUniverso = () => { memoria = null; enCurso = null; ultimoFallo = 0; };
