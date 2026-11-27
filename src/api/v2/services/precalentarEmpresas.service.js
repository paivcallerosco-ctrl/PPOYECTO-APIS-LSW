// =====================================================================================================
// ARCHIVO: services/precalentarEmpresas.service.js  →  DEJAR LISTOS LOS DATOS DE LAS EMPRESAS RECOMENDADAS
// QUÉ HACE: cuando el backend termina de calcular las recomendaciones en segundo plano (precalentarRecomendaciones en
//   recomendaciones.service.js), pide UNA vez los mismos datos que la PWA va a pedir para calificar cada empresa del
//   panel de Mercado (las 5 primeras de cada estrategia): velas, noticias, IV, cadenas, calendario, actividad,
//   fundamentales y su recomendación en modo EMPRESA. Así, cuando alguien abre Mercado, todo sale de la memoria del
//   backend (alpacaLimitador.js y la de cada servicio) en vez de esperar turno con Alpaca.
// POR QUÉ con peticiones HTTP a este mismo servidor: así se usan EXACTAMENTE las mismas rutas, parámetros y memorias
//   que usa la PWA (no se duplica lógica). Son lecturas GET: no cambian nada y no necesitan token.
// No cambia ningún cálculo; solo adelanta descargas. Si algo falla, se ignora (la PWA lo pedirá como siempre).
// =====================================================================================================
import config from '../../../config/config.js';

// Lo mismo que la PWA (pwa/src/lib/analisis.ts y hooks/useMercado.ts): 500 días de velas, noticias de 7 días,
// las 5 primeras empresas de cada estrategia y los mismos vencimientos (mensual ≥ 25 días, mensual ≥ 45 días y LEAPS).
export const DIAS_VELAS = 500;
export const HORAS_NOTICIAS = 168;
export const POR_ESTRATEGIA = 5;
const ESTRATEGIAS = ['pmcc', 'wheel', 'ratio_backspread', 'gamma_scalping'];
const CONCURRENCIA = 3; // empresas a la vez (la fila de Alpaca cuida el límite por minuto de todos modos)

const iso = (d) => d.toISOString().slice(0, 10);
const deIso = (s) => new Date(`${s}T00:00:00Z`);
const diasEntre = (a, b) => Math.round((deIso(b).getTime() - deIso(a).getTime()) / 86400000);
const tercerViernes = (anio, mes) => {
    const d = new Date(Date.UTC(anio, mes, 1));
    const primerViernes = 1 + ((5 - d.getUTCDay() + 7) % 7);
    return iso(new Date(Date.UTC(anio, mes, primerViernes + 14)));
};

/** Copia de vencimientos() + vencimientosBase() de la PWA (lib/dates.ts y hooks/useMercado.ts). hoy = 'AAAA-MM-DD'. */
export const vencimientosBase = (hoy) => {
    const d = deIso(hoy);
    const mensuales = [];
    for (let k = 0; mensuales.length < 5 && k < 10; k++) {
        const anio = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12);
        const mes = (d.getUTCMonth() + k) % 12;
        const v = tercerViernes(anio, mes);
        if (diasEntre(hoy, v) >= 7) mensuales.push(v);
    }
    let anioLeaps = d.getUTCFullYear() + 1;
    let leaps = tercerViernes(anioLeaps, 0);
    while (diasEntre(hoy, leaps) < 380) leaps = tercerViernes(++anioLeaps, 0);
    const conDte = (min) => mensuales.find((v) => diasEntre(hoy, v) >= min) ?? mensuales[mensuales.length - 1];
    return [...new Set([conDte(25), conDte(45), leaps])];
};

/** Las empresas que va a calificar el panel de Mercado: las 5 primeras de cada estrategia, sin repetir. */
export const tickersDelPanel = (resultado, porEstrategia = POR_ESTRATEGIA) => [...new Set(ESTRATEGIAS.flatMap((e) =>
    (resultado?.[e]?.empresas ?? []).slice(0, porEstrategia).map((x) => String(x.ticker).toUpperCase())))];

const base = () => `http://127.0.0.1:${config.PORT}/api/v2`;

/**
 * Pide los datos de cada empresa a este mismo servidor. pedir = fetch (las pruebas mandan uno falso).
 * Regresa cuántas peticiones se hicieron y cuántas fallaron (solo para la consola).
 */
export const precalentarEmpresas = async (tickers, { pedir = (...a) => globalThis.fetch(...a), api = base() } = {}) => {
    let hechas = 0;
    let fallas = 0;
    const get = async (ruta) => {
        hechas += 1;
        try {
            const r = await pedir(`${api}${ruta}`, { headers: { 'x-broker': 'alpaca' } });
            const j = await r.json().catch(() => null);
            if (!r.ok) fallas += 1;
            return j?.data ?? null;
        } catch {
            fallas += 1;
            return null;
        }
    };
    const una = async (t) => {
        const q = encodeURIComponent(t);
        // Primero las velas: de la última sale el "hoy" con el que la PWA escoge los vencimientos de las cadenas
        const velas = await get(`/mercado/barras?ticker=${q}&dias=${DIAS_VELAS}`);
        const ultima = velas?.barras?.[velas.barras.length - 1]?.t;
        const venc = ultima ? vencimientosBase(String(ultima).slice(0, 10)) : [];
        await Promise.all([
            get(`/noticias?ticker=${q}&horas=${HORAS_NOTICIAS}`),
            get(`/volatilidad?ticker=${q}`),
            ...venc.map((v) => get(`/cadenas-opciones/${q}/vivo?vencimiento=${v}`)),
            get(`/calendario?ticker=${q}`),
            get(`/opciones/actividad-inusual?ticker=${q}`),
            get(`/financiero?ticker=${q}`),
            get(`/recomendaciones?ticker=${q}`),
        ]);
    };
    const fila = [...tickers];
    const trabajador = async () => { while (fila.length) await una(fila.shift()); };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, fila.length) }, trabajador));
    return { empresas: tickers.length, peticiones: hechas, fallas };
};
