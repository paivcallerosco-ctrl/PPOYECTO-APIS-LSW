// =====================================================================================================
// ARCHIVO: utils/pmcc.utils.js  →  CONSTANTES Y FUNCIONES QUE COMPARTEN LOS 3 SERVICES DEL PMCC
// PMCC (Poor Man's Covered Call): compras un call LARGO de mucho tiempo (LEAPS, como si tuvieras la acción)
//   y vendes calls CORTOS de un mes encima para cobrar prima, como un covered call pero más barato.
// =====================================================================================================
// Utilidades compartidas del PMCC (pmcc.service, pmccOptimizar.service y pmccRecomendar.service).
// Antes cada archivo tenía su propia copia de estas funciones.
import { leerOCC } from './occ.js';

// Milisegundos en un día (24 × 60 × 60 × 1000 = 86,400,000) y en un año (× 365), para pasar fechas a días/años.
export const MS_POR_DIA = 24 * 60 * 60 * 1000;
export const MS_POR_ANIO = 365 * MS_POR_DIA;

// Valores por defecto del mercado cuando no los mandan en el body
// Si el usuario no manda datos del mercado se usan [Equipo]: tasa libre de riesgo 5% (≈ bonos del Tesoro
// de EE.UU. a 1 año en 2025-2026), volatilidad 30% (típica de una acción grande) y dividendos 0.
export const POR_DEFECTO = { tasa: 0.05, volatilidad: 0.30, dividendos: 0 };

// Regla de CLAUDE.md: el LEAPS va en el dinero con delta de 0.80 o más
// LEAPS con delta ≥ 0.80: se comporta casi como 80 acciones por contrato (sube 80 centavos por dólar) y casi
// no pierde valor por tiempo. Es la regla estándar del PMCC que se acordó en el equipo (CLAUDE.md).
export const DELTA_MIN_LEAPS = 0.80;

// Call corto: vencimiento a 30-45 días (objetivo 35) y delta 0.15-0.40 (objetivo 0.30)
// Call corto [Práctica común del covered call]:
//   vencimiento de 30 a 45 días (objetivo 35): ahí la theta (desgaste diario) es más rápida y aún hay prima buena.
//   delta de 0.15 a 0.40 (objetivo 0.30): ~30% de probabilidad de terminar en el dinero; deja subir la acción
//   y cobra prima decente.
export const VENTANA_CORTO = { desde: 30, hasta: 45, objetivo: 35 };
export const DELTA_CORTO = { min: 0.15, max: 0.40, objetivo: 0.30 };

// Spread bid-ask máximo aceptado: (ask - bid) / mid
// Spread máximo 15% [Equipo]: si (ask − bid) / precio medio > 0.15, el contrato tiene poca liquidez y al
// entrar y salir pierdes mucho. EJEMPLO: bid 1.00, ask 1.20 → (0.20 / 1.10) = 18% → se descarta.
export const SPREAD_MAX = 0.15;

/* ---------- Números y fechas ---------- */
// presente(v): true si el valor vino (no es undefined, null ni texto vacío).
// r2 / r4: redondeo a 2 o 4 decimales.
// diasHasta / aniosHasta: cuánto falta para una fecha (en días / en años).
// fechaEnDias(n): la fecha de dentro de n días en formato 'AAAA-MM-DD'.
export const presente = (v) => v !== undefined && v !== null && v !== '';
export const r2 = (x) => Number(Number(x).toFixed(2));
export const r4 = (x) => Number(Number(x).toFixed(4));
export const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;
export const aniosHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_ANIO;
export const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);

/* ---------- Contratos de la cadena ---------- */
// mid = precio medio = (bid + ask) / 2. bid = lo que te pagan si vendes; ask = lo que pagas si compras.
// spreadRel = (ask − bid) / mid: qué tan caro es entrar y salir (en %).
// conPrecio = el contrato tiene bid y ask mayores a 0 y el ask no es menor que el bid (cotización válida).
export const mid = (c) => (Number(c.bid) + Number(c.ask)) / 2;
export const spreadRel = (c) => (Number(c.ask) - Number(c.bid)) / mid(c);
export const conPrecio = (c) => Number(c.bid) > 0 && Number(c.ask) > 0 && Number(c.ask) >= Number(c.bid);

// Alpaca a veces regresa { snapshots: {...} } y a veces el objeto directo
// Alpaca a veces regresa { snapshots: {...} } y a veces el objeto directo: esto saca lo correcto en los dos casos.
export const snapshotsDe = (crudo) => crudo?.snapshots ?? crudo ?? {};

// Convierte los snapshots de Alpaca en una lista de CALLs. Con `vencimiento` se queda solo con esa fecha.
// leerCalls: convierte la respuesta de Alpaca (snapshots por símbolo OCC) en una lista sencilla de CALLs:
//   { occ, strike, fecha_vencimiento, bid (bp), ask (ap), delta, iv }. Si se pide un vencimiento, solo esa fecha.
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
// candidatos: filtra y ordena contratos para escoger el mejor:
//   1) con precio real y delta; 2) delta entre min y max y spread ≤ 15%; 3) un filtro extra opcional;
//   4) ordena por cercanía a la delta objetivo (|delta − objetivo| más chico primero);
//      si empatan, decide "desempate"; 5) se queda con los primeros "limite".
//   EJEMPLO: objetivo 0.30 y deltas 0.25, 0.31, 0.38 → orden 0.31 (dist 0.01), 0.25 (0.05), 0.38 (0.08).
export const candidatos = (contratos, {
    min, max, objetivo, spreadMax = SPREAD_MAX, limite = Infinity, filtroExtra = () => true, desempate = () => 0,
}) =>
    contratos
        .filter((c) => conPrecio(c) && c.delta != null)
        .filter((c) => c.delta >= min && c.delta <= max && spreadRel(c) <= spreadMax)
        .filter(filtroExtra)
        .sort((a, b) => (Math.abs(a.delta - objetivo) - Math.abs(b.delta - objetivo)) || desempate(a, b))
        .slice(0, limite);
