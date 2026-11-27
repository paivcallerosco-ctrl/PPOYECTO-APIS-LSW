// =====================================================================================================
// ARCHIVO: services/brokers/alpacaLimitador.js  →  FILA ÚNICA PARA TODAS LAS PETICIONES A ALPACA
// QUÉ HACE: que el backend nunca rebase el límite de Alpaca (plan gratuito ≈ 200 peticiones por minuto) aunque la
//   pantalla cargue muchas empresas a la vez. Antes cada servicio se limitaba solo (ej. ratio pedía 5 cadenas a la vez),
//   pero nadie contaba el TOTAL: en un segundo salían cientos de peticiones, Alpaca contestaba 429 ("too many requests")
//   y la API respondía 502.
// CÓMO:
//   1) Ventana deslizante de 60 s (sliding window) [Estándar]: se anota la hora de cada petición que sale; si en los
//      últimos 60 s ya salieron ALPACA_POR_MINUTO (190 por defecto, debajo de 200 para dejar margen), la siguiente espera
//      en la fila hasta que la más vieja cumpla 60 s (no se pierde). Hay una cubeta para la Data API (precios, velas,
//      opciones, noticias) y otra para la Trading API (cuenta, órdenes), porque Alpaca cuenta cada una por separado.
//   2) Máximo ALPACA_SIMULTANEAS peticiones a la vez por cubeta (10 por defecto).
//   3) Si Alpaca aun así responde 429, se pausa TODA la cubeta lo que Alpaca pida (cabecera Retry-After o
//      X-RateLimit-Reset) y se reintenta hasta 4 veces con espera exponencial (1 s, 2 s, 4 s, 8 s) [Práctica].
//      Solo lecturas (GET): una orden nunca se reintenta para no mandarla dos veces.
//   4) Lecturas repetidas: si dos servicios piden la MISMA URL de datos al mismo tiempo, sale una sola petición y ambos
//      reciben la respuesta; y una respuesta buena se guarda ALPACA_CACHE_MS (20 s por defecto). Ej.: /volatilidad,
//      /cadenas-opciones/:t/vivo y /opciones/actividad-inusual piden la misma cadena del mismo vencimiento.
//      Nunca se guardan cuenta, posiciones ni órdenes (eso siempre se pide fresco).
// En las pruebas (node --test) la fila no limita ni guarda: así las pruebas no esperan ni se mezclan entre sí.
// =====================================================================================================
import config from '../../../../config/config.js';

const numero = (valor, porDefecto) => (Number(valor) > 0 ? Number(valor) : porDefecto);
const dormirReal = (ms) => new Promise((r) => setTimeout(r, ms));

// esperaDe429: cuánto pide Alpaca que esperemos. Retry-After viene en segundos; X-RateLimit-Reset es la hora (en
//   segundos desde 1970) en que se rellena el límite. Sin cabeceras: espera exponencial 1 s, 2 s, 4 s, 8 s.
export const esperaDe429 = (headers, intento, ahora = Date.now()) => {
    const base = Math.min(1000 * 2 ** intento, 8000);
    const retry = Number(headers?.get?.('retry-after'));
    if (Number.isFinite(retry) && retry > 0) return Math.min(Math.max(retry * 1000, base), 60000);
    const reset = Number(headers?.get?.('x-ratelimit-reset'));
    if (Number.isFinite(reset) && reset > 0) {
        const ms = reset * 1000 - ahora + 250;
        if (ms > 0) return Math.min(Math.max(ms, base), 60000);
    }
    return base;
};

/**
 * Crea una fila con su propia configuración (las pruebas crean una chica; el servidor usa `limitador`, abajo).
 * porMinuto = peticiones máximas en cualquier ventana de 60 s, simultaneas = peticiones a la vez,
 * cacheMs = cuánto se guarda una lectura buena (0 = no guardar), reintentos = reintentos ante 429.
 */
export const crearLimitador = ({
    porMinuto = 190, simultaneas = 10, cacheMs = 20000, reintentos = 4, maxGuardadas = 400,
    // cacheMs puede ser un número (igual para todo) o una función url → ms (ver duracionGuardado, abajo)
    dormir = dormirReal, reloj = () => Date.now(), fetchFn = (...a) => globalThis.fetch(...a),
} = {}) => {
    const VENTANA_MS = 60000;
    const cubetas = new Map(); // 'datos' | 'trading' → { marcas, enCurso, fila, pausaHasta }
    const guardadas = new Map(); // url → { hasta, promesa }

    const cubetaDe = (nombre) => {
        if (!cubetas.has(nombre)) cubetas.set(nombre, { marcas: [], enCurso: 0, fila: [], pausaHasta: 0, revisando: false });
        return cubetas.get(nombre);
    };

    // atender: deja pasar a los que esperan mientras haya cupo en la ventana, lugar y no haya pausa por 429.
    const atender = async (c) => {
        if (c.revisando) return;
        c.revisando = true;
        try {
            while (c.fila.length) {
                const ahora = reloj();
                while (c.marcas.length && ahora - c.marcas[0] >= VENTANA_MS) c.marcas.shift(); // ya cumplieron 60 s
                if (c.pausaHasta > ahora) { await dormir(c.pausaHasta - ahora); continue; }
                if (c.enCurso >= simultaneas) return; // al terminar una petición se vuelve a llamar a atender
                if (c.marcas.length >= porMinuto) { await dormir(c.marcas[0] + VENTANA_MS - ahora + 5); continue; }
                c.marcas.push(ahora);
                c.enCurso += 1;
                c.fila.shift()();
            }
        } finally {
            c.revisando = false;
        }
    };

    const tomarTurno = (c) => new Promise((r) => { c.fila.push(r); atender(c); });
    const soltarTurno = (c) => { c.enCurso -= 1; atender(c); };

    // Una sola salida a Alpaca (con turno). El tiempo límite empieza a contar cuando sale, no mientras espera en la fila.
    const unaVez = async (c, url, opciones, timeoutMs) => {
        await tomarTurno(c);
        try {
            const extra = timeoutMs > 0 ? { signal: AbortSignal.timeout(timeoutMs) } : {};
            return await fetchFn(url, { ...opciones, ...extra });
        } finally {
            soltarTurno(c);
        }
    };

    // conReintentos: ante 429 pausa la cubeta y vuelve a intentar (solo GET). Devuelve la última respuesta.
    const conReintentos = async (c, url, opciones, timeoutMs, esLectura) => {
        for (let intento = 0; ; intento += 1) {
            const res = await unaVez(c, url, opciones, timeoutMs);
            if (res?.status !== 429 || !esLectura || intento >= reintentos) return res;
            const espera = esperaDe429(res.headers, intento, reloj());
            c.pausaHasta = Math.max(c.pausaHasta, reloj() + espera);
            await dormir(espera);
        }
    };

    // Respuesta → algo que se puede guardar y repartir (el cuerpo de un Response solo se puede leer una vez).
    const copiable = async (res) => ({ status: res.status, headers: res.headers, texto: await res.text() });
    const SIN_CUERPO = new Set([101, 204, 205, 304]);
    const revivir = (g) => new Response(SIN_CUERPO.has(g.status) ? null : g.texto, { status: g.status, headers: g.headers });

    const limpiarGuardadas = () => {
        const ahora = reloj();
        for (const [k, g] of guardadas) if (g.hasta <= ahora) guardadas.delete(k);
        while (guardadas.size > maxGuardadas) guardadas.delete(guardadas.keys().next().value);
    };

    /**
     * pedir(url, opciones, { timeoutMs, cubeta, guardar }): igual que fetch, pero con fila, reintentos y respuestas
     * compartidas. guardar = true solo para lecturas de datos de mercado (nunca cuenta ni órdenes).
     */
    const pedir = async (url, opciones = {}, { timeoutMs = 0, cubeta = 'datos', guardar = false } = {}) => {
        const c = cubetaDe(cubeta);
        const esLectura = !opciones.method || String(opciones.method).toUpperCase() === 'GET';
        const msGuardar = typeof cacheMs === 'function' ? Number(cacheMs(String(url))) || 0 : cacheMs;
        if (!(guardar && esLectura && msGuardar > 0)) return conReintentos(c, url, opciones, timeoutMs, esLectura);

        const clave = String(url);
        const previa = guardadas.get(clave);
        if (previa && previa.hasta > reloj()) return revivir(await previa.promesa);
        const promesa = conReintentos(c, url, opciones, timeoutMs, true).then(copiable);
        // Mientras sale, cualquiera que pida lo mismo se "sube" a esta petición
        guardadas.set(clave, { hasta: Number.POSITIVE_INFINITY, promesa });
        try {
            const g = await promesa;
            if (g.status === 200) guardadas.set(clave, { hasta: reloj() + msGuardar, promesa });
            else guardadas.delete(clave); // un error no se guarda: el siguiente lo vuelve a intentar
            limpiarGuardadas();
            return revivir(g);
        } catch (error) {
            guardadas.delete(clave);
            throw error;
        }
    };

    // estado: para diagnóstico (cuántas esperan, cuántas van en camino, cuántas respuestas guardadas).
    const estado = () => ({
        guardadas: guardadas.size,
        cubetas: Object.fromEntries([...cubetas].map(([k, c]) => [k, { esperando: c.fila.length, en_curso: c.enCurso, ultimo_minuto: c.marcas.length }])),
    });

    return { pedir, estado, limpiar: () => guardadas.clear() };
};

// ---------- Cuánto se guarda cada respuesta (para que la PWA cargue rápido) ----------
// Con el plan gratuito Alpaca deja ~200 peticiones por minuto, y abrir Mercado pide ~600 (cadenas, precios, velas,
// noticias y operaciones de ~20 empresas): eran ~3 minutos esperando turno. Pero casi todo se vuelve a pedir igual:
// el mismo precio para cada cadena, las mismas velas en Mercado y en el Screener, etc. Guardando más tiempo lo que NO
// cambia, la segunda vez sale de memoria al instante y la primera gasta menos turnos [Equipo]:
//   - Mercado CERRADO (fin de semana, antes de 9:30 o después de 16:00 de Nueva York): nada se mueve → 15 minutos.
//   - Mercado ABIERTO: velas diarias, noticias, dividendos, lista de contratos y empresas → 5 minutos (cambian poco);
//     precios, cotizaciones y cadenas (snapshots, quotes, trades) → 20 s (lo de siempre, para no mostrar precios viejos).
export const GUARDAR_CERRADO_MS = 15 * 60 * 1000;
export const GUARDAR_LENTO_MS = 5 * 60 * 1000;
export const GUARDAR_RAPIDO_MS = 20000;
export const mercadoAbiertoNY = (ahora = new Date()) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(ahora).map((x) => [x.type, x.value]));
    if (['Sat', 'Sun'].includes(p.weekday)) return false;
    const m = Number(p.hour) * 60 + Number(p.minute);
    return m >= 9 * 60 + 30 && m < 16 * 60;
};
const LENTO = /\/v2\/stocks\/bars|timeframe=1Day|\/v1beta1\/news|corporate-actions|\/v2\/options\/contracts|\/v2\/assets/;
export const duracionGuardado = (url, ahora = new Date()) => {
    if (!mercadoAbiertoNY(ahora)) return GUARDAR_CERRADO_MS;
    // Velas de minutos (intradía) sí cambian: se tratan como precio
    if (/\/v2\/stocks\/bars/.test(url) && /timeframe=(\d+)(Min|Hour)/i.test(url)) return GUARDAR_RAPIDO_MS;
    return LENTO.test(url) ? GUARDAR_LENTO_MS : GUARDAR_RAPIDO_MS;
};

// En pruebas (node --test pone NODE_TEST_CONTEXT) no se limita ni se guarda nada; solo se reintenta ante 429.
const enPruebas = Boolean(process.env.NODE_TEST_CONTEXT) || process.env.NODE_ENV === 'test';

export const limitador = crearLimitador(enPruebas
    ? { porMinuto: 1e9, simultaneas: 1e9, cacheMs: 0, dormir: async () => {} }
    : {
        porMinuto: numero(process.env.ALPACA_POR_MINUTO, 190),
        simultaneas: numero(process.env.ALPACA_SIMULTANEAS, 10),
        // ALPACA_CACHE_MS en el .env fija un tiempo igual para todo (0 = no guardar); sin él, duracionGuardado
        cacheMs: /^\d+$/.test(String(process.env.ALPACA_CACHE_MS ?? '')) ? Number(process.env.ALPACA_CACHE_MS) : duracionGuardado,
        // Más respuestas guardadas: con ~20 empresas × (cadenas + velas + precios) las 400 de antes se llenaban y se borraban
        maxGuardadas: 2000,
    });

// cubetaDe: la Trading API (paper-api / api.alpaca.markets) tiene su propio límite; todo lo demás es Data API.
const esTrading = (url) => String(url).startsWith(String(config.ALPACA_TRADING_URL));
// Lecturas de la Trading API que son datos de mercado (contratos de opciones, empresas): esas sí se pueden guardar.
const tradingGuardable = (url) => /\/v2\/(options\/contracts|assets)/.test(String(url));

/**
 * pedirAlpaca(url, opciones, timeoutMs): lo que usan alpaca.adapter.js, alpaca.datos.js y alpaca.universo.js en vez de
 * fetch. Regresa el mismo Response; si Alpaca no responde a tiempo lanza TimeoutError (cada archivo lo convierte en 502).
 */
export const pedirAlpaca = (url, opciones = {}, timeoutMs = config.ALPACA_TIMEOUT_MS) => {
    const trading = esTrading(url);
    return limitador.pedir(url, opciones, {
        timeoutMs,
        cubeta: trading ? 'trading' : 'datos',
        guardar: !trading || tradingGuardable(url),
    });
};

export const estadoLimitador = () => limitador.estado();
