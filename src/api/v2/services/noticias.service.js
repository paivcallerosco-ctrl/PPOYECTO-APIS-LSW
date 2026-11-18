// =====================================================================================================
// ARCHIVO: services/noticias.service.js  →  NOTICIAS Y SU EFECTO EN CADA ESTRATEGIA
// QUÉ HACE: trae noticias de Alpaca y las clasifica por PALABRAS CLAVE (sin IA): qué tipo de evento es,
//   qué tan fuerte (peso) y si suena buena o mala (tono). Luego dice si eso ayuda o estorba a cada estrategia.
// POR QUÉ: una noticia fuerte anticipa un movimiento brusco. Vender volatilidad (Wheel, Ratio) sufre;
//   comprar volatilidad (Gamma, Backspread) gana.
// =====================================================================================================
// Noticias por empresa y su efecto en cada estrategia.
// Las noticias vienen de Alpaca (con distintas fuentes originales) y NO traen si son buenas o malas: aquí se clasifican
// por palabras clave del titular y del resumen (tipo de evento y tono), sin IA ni costo extra.
// La idea: una noticia fuerte (CEO, resultados, demanda, fusión) anticipa un movimiento brusco del precio.
//   - Estrategias que VENDEN volatilidad (The Wheel, Ratio, la call corta del PMCC) sufren con ese movimiento.
//   - Estrategias que COMPRAN volatilidad (Gamma Scalping, Backspread) se benefician.
import boom from '@hapi/boom';
import { getBrokerDatos as getBroker } from './brokers/index.js';
import * as alpacaNoticias from './brokers/alpaca.adapter.js';

// 72 h (3 días) por defecto y máximo 24 × 7 = 168 h (1 semana) [Equipo]. MS_POR_HORA = 60 × 60 × 1000.
// TITULARES_POR_EMPRESA = 3: solo se muestran los 3 más importantes.
const HORAS_POR_DEFECTO = 72;
const HORAS_MAX = 24 * 7;
const MS_POR_HORA = 60 * 60 * 1000;
const TITULARES_POR_EMPRESA = 3;

// Tipos de evento: palabras clave (inglés, como llegan del proveedor) y su peso
// EVENTOS: tipo → { peso, patrón de palabras en inglés (así llegan las noticias) } [Equipo].
//   peso 3 = evento FUERTE (directivos, resultados, demandas, fusiones): suele mover mucho el precio.
//   peso 1 = evento leve (calificación de analistas, producto nuevo).
export const EVENTOS = {
    DIRECTIVOS: { peso: 3, patron: /\b(ceo|cfo|coo|chief executive|founder|chairman|board of directors|executive|resigns?|steps? down|ousted|appoint(s|ed)?|succession|relationship|affair|scandal)\b/i },
    RESULTADOS: { peso: 3, patron: /\b(earnings|eps|revenue|quarterly|q[1-4]|guidance|outlook|results|forecast)\b/i },
    LEGAL: { peso: 3, patron: /\b(lawsuit|sues?|sued|probe|investigation|subpoena|sec|doj|ftc|antitrust|regulators?|fined?|settlement|ban(s|ned)?|export (curbs|controls|restrictions))\b/i },
    FUSIONES: { peso: 3, patron: /\b(merger|merge|acquires?|acquisition|buyout|takeover|to buy|spin-?off)\b/i },
    CALIFICACION: { peso: 1, patron: /\b(upgrades?|downgrades?|price target|rating|initiates coverage|analysts?)\b/i },
    PRODUCTO: { peso: 1, patron: /\b(launch(es|ed)?|unveils?|new (chip|product|model)|fda|approval|recall)\b/i },
};

// "raises" cuenta como positivo (sube guía, sube dividendo) salvo en "raises questions/concerns/doubts"
// POSITIVO / NEGATIVO: palabras que dan el tono. "raises" es positivo (sube guía) salvo "raises questions/concerns/doubts".
const POSITIVO = /\b(beats?|surges?|soars?|jumps?|rall(y|ies)|record|raises?(?!\s+(questions|concerns|doubts))|upgrades?|tops|strong|gains?|approval)\b/i;
const NEGATIVO = /\b(miss(es)?|plunges?|falls?|drops?|slumps?|sinks?|tumbles?|downgrades?|lawsuit|probe|cuts?|resigns?|ousted|scandal|recall|warns?|weak|loss|fraud|ban(s|ned)?|mislead(s|ing)?|misled|fallout|affair|concerns?|doubts?|raises (questions|concerns|doubts))\b/i;

const presente = (v) => v !== undefined && v !== null && v !== '';

// Clasifica una noticia: tipos de evento que menciona, peso y tono (−1 negativo, 0 neutro, +1 positivo)
// clasificarNoticia: peso = el mayor peso de los eventos encontrados (0.5 si no encontró ninguno).
//   tono: +1 si solo hay palabras positivas, −1 si solo negativas, 0 si hay de las dos o de ninguna.
export const clasificarNoticia = (noticia) => {
    const texto = `${noticia?.titular ?? ''} ${noticia?.resumen ?? ''}`;
    const eventos = Object.entries(EVENTOS).filter(([, e]) => e.patron.test(texto)).map(([nombre]) => nombre);
    const peso = eventos.length ? Math.max(...eventos.map((e) => EVENTOS[e].peso)) : 0.5;
    const pos = POSITIVO.test(texto);
    const neg = NEGATIVO.test(texto);
    const tono = pos === neg ? 0 : (pos ? 1 : -1);
    return { eventos: eventos.length ? eventos : ['OTRA'], peso, tono };
};

// Resumen de las noticias de UNA empresa: nivel de actividad (ALTO / MEDIO / BAJO / SIN_NOTICIAS), eventos y tono
// resumirEmpresa — FÓRMULA:
//   intensidad = Σ (peso × factor)   tono = Σ (tono × factor)
//   factor = 1 si la noticia es de las últimas 24 h, 0.5 si es más vieja (lo reciente pesa el doble) [Equipo].
//   nivel: ALTO si hubo un evento fuerte (peso 3) en 24 h o intensidad ≥ 6; MEDIO si intensidad ≥ 2; si no, BAJO.
// EJEMPLO: 1 noticia de resultados hoy (3 × 1) + 2 de analistas de ayer (1 × 0.5 × 2) → intensidad 4, pero hay evento fuerte hoy → ALTO.
export const resumirEmpresa = (noticias = [], ahora = Date.now()) => {
    if (!noticias.length) {
        return { nivel: 'SIN_NOTICIAS', intensidad: 0, cantidad: 0, eventos: [], tono: 'NEUTRO', titulares: [] };
    }

    let intensidad = 0;
    let tono = 0;
    let fuerteReciente = false;
    const eventos = new Set();

    const clasificadas = noticias.map((n) => {
        const c = clasificarNoticia(n);
        const horas = (ahora - new Date(n.fecha).getTime()) / MS_POR_HORA;
        const factor = horas <= 24 ? 1 : 0.5; // lo de las últimas 24 h pesa el doble
        intensidad += c.peso * factor;
        tono += c.tono * factor;
        c.eventos.filter((e) => e !== 'OTRA').forEach((e) => eventos.add(e));
        if (c.peso >= 3 && horas <= 24) fuerteReciente = true;
        return { ...n, ...c };
    });

    // ALTO: un evento fuerte en las últimas 24 h o mucha actividad. MEDIO: algo de actividad.
    const nivel = fuerteReciente || intensidad >= 6 ? 'ALTO' : intensidad >= 2 ? 'MEDIO' : 'BAJO';

    return {
        nivel,
        intensidad: Number(intensidad.toFixed(2)),
        cantidad: noticias.length,
        eventos: [...eventos],
        // tono final: > 0.5 POSITIVO, < −0.5 NEGATIVO, en medio NEUTRO.
        tono: tono > 0.5 ? 'POSITIVO' : tono < -0.5 ? 'NEGATIVO' : 'NEUTRO',
        titulares: clasificadas
            .sort((a, b) => b.peso - a.peso || new Date(b.fecha) - new Date(a.fecha))
            .slice(0, TITULARES_POR_EMPRESA)
            .map(({ titular, fecha, fuente, url, eventos: ev, tono: t }) => ({
                titular, fecha, fuente, url, eventos: ev, tono: t > 0 ? 'POSITIVO' : t < 0 ? 'NEGATIVO' : 'NEUTRO',
            })),
    };
};

// Agrupa una lista de noticias por ticker (una noticia puede mencionar varias empresas)
// agruparPorTicker: una noticia puede mencionar varias empresas; se cuenta en cada una.
export const agruparPorTicker = (noticias, tickers, ahora = Date.now()) => {
    const porTicker = Object.fromEntries(tickers.map((t) => [t, []]));
    for (const n of noticias) {
        for (const t of n.tickers ?? []) if (porTicker[t]) porTicker[t].push(n);
    }
    return Object.fromEntries(Object.entries(porTicker).map(([t, lista]) => [t, resumirEmpresa(lista, ahora)]));
};

// Efecto de las noticias en una estrategia. Lo usa cada recomendador:
//   { accion: 'DESCARTAR' | 'BAJAR' | 'SUBIR' | 'NINGUNA', factor (multiplica el puntaje), motivo }
// estrategia: 'wheel' | 'pmcc' | 'ratio' | 'backspread' | 'gamma_scalping'
// efectoEnEstrategia: regresa un factor que MULTIPLICA el puntaje de la estrategia [Equipo]:
//   ALTO  → Wheel/Ratio: 0 (descartar) · PMCC: × 0.7 · Gamma/Backspread: × 1.3
//   MEDIO → Wheel con tono negativo: 0 · Wheel/Ratio/PMCC: × 0.85 · Gamma/Backspread: × 1.1
//   SIN NOTICIAS → Gamma/Backspread: × 0.9 (si la acción no se mueve, el theta se come la ganancia)
//   Lo demás: × 1 (sin efecto).
export const efectoEnEstrategia = (resumen, estrategia) => {
    const nivel = resumen?.nivel ?? 'SIN_NOTICIAS';
    const detalle = resumen?.eventos?.length ? ` (${resumen.eventos.join(', ')})` : '';
    const venderVol = ['wheel', 'ratio'].includes(estrategia);
    const comprarVol = ['gamma_scalping', 'backspread'].includes(estrategia);

    if (nivel === 'ALTO') {
        if (venderVol) {
            return { accion: 'DESCARTAR', factor: 0, motivo: `Noticias fuertes${detalle}: riesgo de un movimiento brusco; no conviene vender volatilidad.` };
        }
        if (estrategia === 'pmcc') {
            return { accion: 'BAJAR', factor: 0.7, motivo: `Noticias fuertes${detalle}: la call corta puede quedar en el dinero.` };
        }
        if (comprarVol) {
            return { accion: 'SUBIR', factor: 1.3, motivo: `Noticias fuertes${detalle}: se espera más movimiento, favorece comprar volatilidad.` };
        }
    }

    if (nivel === 'MEDIO') {
        // Con tono negativo, el put del Wheel tiene más probabilidad de asignarse con pérdida
        if (estrategia === 'wheel' && resumen.tono === 'NEGATIVO') {
            return { accion: 'DESCARTAR', factor: 0, motivo: `Noticias negativas${detalle}: más probabilidad de que asignen el put con pérdida.` };
        }
        if (venderVol || estrategia === 'pmcc') {
            return { accion: 'BAJAR', factor: 0.85, motivo: `Hay noticias${detalle}: algo más de riesgo de movimiento.` };
        }
        if (comprarVol) {
            return { accion: 'SUBIR', factor: 1.1, motivo: `Hay noticias${detalle}: algo más de movimiento esperado.` };
        }
    }

    if (comprarVol && nivel === 'SIN_NOTICIAS') {
        return { accion: 'BAJAR', factor: 0.9, motivo: 'Sin noticias: es probable que la acción se mueva poco y el theta se coma la ganancia.' };
    }

    return { accion: 'NINGUNA', factor: 1, motivo: nivel === 'SIN_NOTICIAS' ? 'Sin noticias recientes.' : 'Noticias sin impacto relevante.' };
};


// Noticias de varias empresas para recomendaciones.
// El broker seleccionado se usa para operar y consultar mercado; las noticias
// de los recomendadores siempre se consultan en Alpaca.
// Se conserva el tercer argumento para identificar el broker de operaciones
// en los errores, sin alterar el contrato { TICKER: resumen } de las estrategias.
// noticiasPorTicker: para los recomendadores; siempre pide a Alpaca. Si falla regresa null (los recomendadores siguen sin noticias).
export const noticiasPorTicker = async (
    tickers,
    horas = HORAS_POR_DEFECTO,
    brokerNombre = 'alpaca'
) => {
    try {
        const simbolos = [...new Set(
            (Array.isArray(tickers) ? tickers : [tickers])
                .map((t) => String(t ?? '').trim().toUpperCase())
                .filter(Boolean)
        )];

        if (!simbolos.length) return {};

        // Nunca consultar las noticias del broker de operaciones desde los recomendadores.
        const noticias = await alpacaNoticias.obtenerNoticias({
            symbols: simbolos,
            horas,
        });

        if (!Array.isArray(noticias)) {
            throw new Error('Formato de noticias inválido.');
        }

        return agruparPorTicker(noticias, simbolos);

    } catch (error) {
        console.warn(
            `Noticias para recomendaciones (${brokerNombre}): ${error.message}`
        );

        return null;
    }
};

// GET /noticias?ticker=NVDA&horas=72&broker=webull
// obtenerNoticias: GET /noticias. maxPaginas 6 = hasta 6 páginas de resultados del proveedor.
//   Si el broker no da noticias (501) no truena: regresa lista vacía con un aviso.
export const obtenerNoticias = async (query = {}) => {
    const ticker = String(query.ticker ?? '')
        .trim()
        .toUpperCase();

    if (!ticker) {
        throw boom.badRequest(
            'ticker es obligatorio (ej. ?ticker=NVDA).'
        );
    }

    const brokerNombre = String(query.broker ?? 'alpaca')
        .trim()
        .toLowerCase();

    // Validar el broker antes de consultar noticias.
    const broker = getBroker(brokerNombre);

    let horas = HORAS_POR_DEFECTO;

    if (presente(query.horas)) {
        horas = Number(query.horas);

        if (
            !Number.isFinite(horas) ||
            horas <= 0 ||
            horas > HORAS_MAX
        ) {
            throw boom.badRequest(
                `horas debe ser un número mayor a 0 y hasta ${HORAS_MAX}.`
            );
        }
    }

    const ahora = Date.now();
    let noticias = [];
    let aviso = null;

    try {
        noticias = await broker.obtenerNoticias({
            symbols: [ticker],
            horas,
            maxPaginas: 6,
        });

        if (!Array.isArray(noticias)) {
            throw boom.badGateway(
                'El broker devolvió un formato de noticias inválido.'
            );
        }
    } catch (error) {
        if (error.output?.statusCode !== 501) {
            throw error;
        }

        aviso = error.message;
        noticias = [];
    }

    // propias = solo las noticias que de verdad mencionan este ticker.
    const propias = noticias.filter((n) =>
        Array.isArray(n.tickers) &&
        n.tickers.some(
            (t) => String(t).toUpperCase() === ticker
        )
    );

    const resumen = resumirEmpresa(propias, ahora);

    return {
        ticker,
        broker: brokerNombre,
        horas,
        calculado_en: new Date(ahora).toISOString(),

        resumen: {
            nivel: resumen.nivel,
            intensidad: resumen.intensidad,
            cantidad: resumen.cantidad,
            eventos: resumen.eventos,
            tono: resumen.tono,
        },

        efecto_por_estrategia: Object.fromEntries(
            [
                'wheel',
                'pmcc',
                'ratio',
                'backspread',
                'gamma_scalping',
            ].map((estrategia) => [
                estrategia,
                efectoEnEstrategia(resumen, estrategia),
            ])
        ),

        noticias: propias.map((n) => ({
            ...n,
            ...clasificarNoticia(n),
        })),

        nota:
            'Clasificación por palabras clave del titular y el resumen. ' +
            'Es una guía, no una recomendación de inversión.',

        ...(aviso ? { aviso } : {}),
    };
};