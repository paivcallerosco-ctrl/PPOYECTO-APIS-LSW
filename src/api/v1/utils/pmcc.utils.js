// Utilidades compartidas del PMCC (pmcc.service, pmccOptimizar.service y pmccRecomendar.service).
// Antes cada archivo tenía su propia copia de estas funciones.
import { leerOCC } from './occ.js';

export const MS_POR_DIA = 24 * 60 * 60 * 1000;
export const MS_POR_ANIO = 365 * MS_POR_DIA;

// Valores por defecto del mercado cuando no los mandan en el body
export const POR_DEFECTO = { tasa: 0.05, volatilidad: 0.30, dividendos: 0 };

// Regla de CLAUDE.md: el LEAPS va en el dinero con delta de 0.80 o más
export const DELTA_MIN_LEAPS = 0.80;

// Call corto: vencimiento a 30-45 días (objetivo 35) y delta 0.15-0.40 (objetivo 0.30)
export const VENTANA_CORTO = { desde: 30, hasta: 45, objetivo: 35 };
export const DELTA_CORTO = { min: 0.15, max: 0.40, objetivo: 0.30 };

// Spread bid-ask máximo aceptado: (ask - bid) / mid
export const SPREAD_MAX = 0.15;

/* ---------- Números y fechas ---------- */
export const presente = (v) => v !== undefined && v !== null && v !== '';
export const r2 = (x) => Number(Number(x).toFixed(2));
export const r4 = (x) => Number(Number(x).toFixed(4));
export const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;
export const aniosHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_ANIO;
export const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);

/* ---------- Contratos de la cadena ---------- */
export const mid = (c) => (Number(c.bid) + Number(c.ask)) / 2;
export const spreadRel = (c) => (Number(c.ask) - Number(c.bid)) / mid(c);
export const conPrecio = (c) => Number(c.bid) > 0 && Number(c.ask) > 0 && Number(c.ask) >= Number(c.bid);

// Alpaca a veces regresa { snapshots: {...} } y a veces el objeto directo
export const snapshotsDe = (crudo) => crudo?.snapshots ?? crudo ?? {};

// Convierte los snapshots de Alpaca en una lista de CALLs. Con `vencimiento` se queda solo con esa fecha.
export const leerCalls = (snapshots, vencimiento = null) => {
    const salida = [];

    for (const [occ, snap] of Object.entries(snapshots ?? {})) {
        let meta;

        try { meta = leerOCC(occ); } catch { continue; }

        if (meta.tipo !== 'CALL') continue;

        if (vencimiento && meta.fecha_vencimiento !== vencimiento) continue;

        salida.push({
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            bid: snap?.latestQuote?.bp ?? null,
            ask: snap?.latestQuote?.ap ?? null,
            delta: snap?.greeks?.delta != null ? Number(snap.greeks.delta) : null,
            iv: snap?.impliedVolatility != null ? Number(snap.impliedVolatility) : null,
        });
    }

    return salida;
};

// Contratos con precio real, delta dentro del rango y spread aceptable, ordenados por cercanía
// a la delta objetivo. `desempate` decide entre dos con la misma distancia a la delta.
export const candidatos = (contratos, {
    min, max, objetivo, spreadMax = SPREAD_MAX, limite = Infinity, filtroExtra = () => true, desempate = () => 0,
}) =>
    contratos
        .filter((c) => conPrecio(c) && c.delta != null)
        .filter((c) => c.delta >= min && c.delta <= max && spreadRel(c) <= spreadMax)
        .filter(filtroExtra)
        .sort((a, b) => (Math.abs(a.delta - objetivo) - Math.abs(b.delta - objetivo)) || desempate(a, b))
        .slice(0, limite);
