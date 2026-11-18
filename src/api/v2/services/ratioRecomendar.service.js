// =====================================================================================================
// ARCHIVO: services/ratioRecomendar.service.js  →  RECOMENDAR RATIO SPREAD O BACKSPREAD
// IDEA EN UNA LÍNEA: comparar 3 volatilidades para saber si conviene COMPRAR o VENDER volatilidad:
//   HV5  = qué tanto se movió la última semana   HV20 = qué tanto se movió el último mes   IV = lo que el mercado cobra.
//   IV < HV20 y HV5 > HV20 → volatilidad barata y subiendo → BACKSPREAD (comprar volatilidad).
//   IV > HV20 y HV5 < HV20 → volatilidad cara y bajando   → RATIO (vender volatilidad).
// =====================================================================================================
// Recomendación de Ratio Spread / Backspread de CALLs para GET /recomendaciones.
//
// Dos variantes con criterio opuesto (una acción cae en una sola o se descarta):
//   BACKSPREAD (VENTA 1 en K1, COMPRA 2 en K2; largo vega)  → COMPRAR volatilidad barata y en aumento:
//       IV < HV20  y  HV5 > HV20
//   RATIO      (COMPRA 1 en K1, VENTA 2 en K2; corto vega)  → VENDER volatilidad cara y bajando:
//       IV > HV20  y  HV5 < HV20
//   En ambas: HV20 >= HV_MIN. Los empates (HV5 = HV20 o IV = HV20) no dan dirección y se descartan.
//
// Embudo en dos etapas para gastar pocas llamadas al broker:
//   Etapa 1: solo con las barras diarias se exige HV20 >= HV_MIN y HV5 ≠ HV20, y se etiqueta la variante
//            candidata (HV5 > HV20 → BACKSPREAD, HV5 < HV20 → RATIO). Se eligen FINALISTAS con cupos
//            balanceados por variante, priorizando la mayor |HV5 − HV20| / HV20 (tendencia más marcada).
//   Etapa 2: solo a las finalistas se les pide la cadena de CALLs (máximo CONCURRENCIA a la vez); la IV del call ATM
//            (~45 días) confirma o no la variante candidata.
// Todo lo que no pasa va a `descartadas` con su razón.
import { volatilidadRealizada } from '../quant/volatilidad.js';
import { getBrokerDatos as getBroker } from './brokers/index.js'; // cadena completa (precio teórico si falta cotización)
import { leerOCC } from '../utils/occ.js';
import { efectoEnEstrategia } from './noticias.service.js';

// NÚMEROS [Equipo]: HV_MIN 0.10 = 10 % anual (acciones que casi no se mueven no sirven); 30 finalistas; 5 cadenas a la vez;
//   TOP 5 por variante; 21 cierres = 20 rendimientos; 1e-6 = 0.000001 (diferencia tan chica que se toma como empate);
//   IV del call ATM a 30-60 días (objetivo 45); cadena solo ±10 % del precio (alcanza para ATM y K2 ≈ +5 %).
const HV_MIN = 0.10;              // HV20 mínima (decimal) para considerar la acción
const FINALISTAS = 30;            // acciones que pasan a la etapa 2 (1 petición de cadena por cada una)
const CONCURRENCIA = 5;           // cadenas pedidas a la vez
const TOP = 5;                    // empresas que se devuelven POR VARIANTE
const MIN_CIERRES = 21;           // 21 cierres = 20 rendimientos para la HV de 20 días
const TOLERANCIA_EMPATE = 1e-6;   // |HV5 − HV20| menor a esto se considera empate (sin dirección)
const VENTANA_IV = { desde: 30, hasta: 60, objetivo: 45 }; // vencimiento del call ATM para la IV, días de calendario
const MARGEN_STRIKE = 0.10;       // la cadena se pide solo ±10% alrededor del spot (basta para el ATM y K2 ≈ +5%)
const VARIANTES = ['BACKSPREAD', 'RATIO']; // valores que acepta construirPiernasRatio (quant/multipierna.js)

// MS_POR_DIA = 24 × 60 × 60 × 1000. enPct = × 100 (0.3512 → 35.12); pts = diferencia en puntos porcentuales.
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const dosDigitos = (n) => String(n).padStart(2, '0');
const r2 = (x) => Number(Number(x).toFixed(2));
const enPct = (x) => r2(x * 100);                        // 0.3512 → 35.12
const pct = (x) => `${(x * 100).toFixed(2)}%`;          // 0.3512 → "35.12%"
const pts = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(2)} pts`;
const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);

// Días de calendario entre hoy (UTC) y una fecha 'YYYY-MM-DD'
const diasHasta = (fecha) => {
    const hoy = new Date();
    const inicio = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate());
    return Math.round((new Date(`${fecha}T00:00:00Z`).getTime() - inicio) / MS_POR_DIA);
};

// Tercer viernes (vencimiento mensual estándar) de un mes, en UTC
// tercerViernes: primer viernes = 1 + ((5 − día de la semana del día 1 + 7) mod 7); tercero = primero + 14 (ver calendario.service.js).
const tercerViernes = (anio, mes) => {
    const diaSemanaDel1 = new Date(Date.UTC(anio, mes, 1)).getUTCDay(); // 0 = domingo … 5 = viernes
    const primerViernes = 1 + ((5 - diaSemanaDel1 + 7) % 7);
    return new Date(Date.UTC(anio, mes, primerViernes + 14));
};

// Vencimiento mensual estándar: el tercer viernes del primer mes cuyo tercer viernes quede al menos `diasMin`
// días después de `desde`. Devuelve 'YYYY-MM-DD'. No considera feriados.
// YA NO se usa para body_para_guardar: el body usa el mismo vencimiento de la cadena donde se leyó la IV
// (vencimiento_iv), para que la volatilidad y la posición se refieran al mismo contrato. Se conserva exportada
// porque la usan las pruebas y puede servir como respaldo.
export const vencimientoMensual = (desde = new Date(), diasMin = 30) => {
    const d = new Date(desde);
    if (isNaN(d)) throw new RangeError('vencimientoMensual: fecha "desde" inválida.');
    const hoy = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const limite = hoy + diasMin * MS_POR_DIA;
    let anio = d.getUTCFullYear();
    let mes = d.getUTCMonth();
    for (let i = 0; i < 24; i++) {
        const tv = tercerViernes(anio, mes);
        if (tv.getTime() >= limite) {
            return `${tv.getUTCFullYear()}-${dosDigitos(tv.getUTCMonth() + 1)}-${dosDigitos(tv.getUTCDate())}`;
        }
        mes += 1;
        if (mes > 11) { mes = 0; anio += 1; }
    }
    throw new RangeError('vencimientoMensual: no se encontró un vencimiento en los próximos 24 meses.');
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

// ---------- Etapa 1: volatilidad realizada con las barras diarias ----------

// Devuelve { ticker, spot, hv5, hv20, candidata, tendencia } si califica a alguna variante,
// o { ticker, razon } si se descarta. tendencia = |HV5 − HV20| / HV20.
// evaluarVolatilidad (etapa 1, sin internet): HV5 y HV20 con quant/volatilidad.js (desv. estándar × √252).
//   tendencia = |HV5 − HV20| / HV20 = qué tan marcado es el cambio. EJ: HV5 30 %, HV20 20 % → 0.10 / 0.20 = 50 %.
export const evaluarVolatilidad = (ticker, spot, barrasTicker) => {
    if (!(Number(spot) > 0)) return { ticker, razon: 'sin precio spot' };
    if (!Array.isArray(barrasTicker)) return { ticker, razon: 'datos insuficientes: sin barras diarias' };

    const cierres = barrasTicker.map((b) => b?.c).filter((c) => Number.isFinite(c) && c > 0);
    if (cierres.length < MIN_CIERRES) {
        return { ticker, razon: `datos insuficientes: ${cierres.length} cierres (se necesitan ${MIN_CIERRES})` };
    }

    const hv20 = volatilidadRealizada(cierres, 20);
    const hv5 = volatilidadRealizada(cierres, 5);
    if (hv20 == null || hv5 == null) return { ticker, razon: 'datos insuficientes para calcular HV5 y HV20' };

    if (hv20 < HV_MIN) {
        return { ticker, razon: `HV20 ${pct(hv20)} menor que el mínimo ${enPct(HV_MIN)}% (no califica a ninguna variante)` };
    }
    if (Math.abs(hv5 - hv20) < TOLERANCIA_EMPATE) {
        return { ticker, razon: `HV5 igual a HV20 (${pct(hv20)}): sin dirección de volatilidad, no califica a ninguna variante` };
    }

    return {
        ticker,
        spot: Number(spot),
        hv5,
        hv20,
        candidata: hv5 > hv20 ? 'BACKSPREAD' : 'RATIO',
        tendencia: Math.abs(hv5 - hv20) / hv20,
    };
};

// Elige las finalistas: cupos balanceados por variante (la mitad para cada una); si una variante no llena su cupo,
// el sobrante pasa a la otra. Dentro de cada variante, mayor tendencia |HV5 − HV20| / HV20 primero.
// elegirFinalistas: la mitad de lugares para cada variante (15 y 15); si una no llena, el sobrante va a la otra.
export const elegirFinalistas = (pasan, total = FINALISTAS) => {
    const porVariante = Object.fromEntries(
        VARIANTES.map((v) => [v, pasan.filter((a) => a.candidata === v).sort((a, b) => b.tendencia - a.tendencia)])
    );
    const cupoBase = Math.floor(total / VARIANTES.length);
    const elegidas = new Set();
    for (const v of VARIANTES) porVariante[v].slice(0, cupoBase).forEach((a) => elegidas.add(a));
    // Lugares sobrantes: los mejores restantes de cualquier variante
    const restantes = pasan.filter((a) => !elegidas.has(a)).sort((a, b) => b.tendencia - a.tendencia);
    for (const a of restantes) {
        if (elegidas.size >= total) break;
        elegidas.add(a);
    }
    return {
        finalistas: pasan.filter((a) => elegidas.has(a)),
        fuera: pasan.filter((a) => !elegidas.has(a)),
    };
};

// ---------- Etapa 2: IV del call ATM con la cadena ----------

// De los snapshots de la cadena, elige el vencimiento entre 30 y 60 días más cercano a 45 cuyo call ATM
// (strike más cercano al spot) tenga IV > 0. Devuelve { iv, strike, fecha_vencimiento, occ, strikes } o null,
// donde `strikes` son los strikes de CALL que existen en la cadena para ese vencimiento (ordenados).
// ivCallATM: ATM ("at the money") = el strike más cercano al precio actual. Se escoge el vencimiento más cercano a 45 días.
export const ivCallATM = (crudo, spot) => {
    const snapshots = crudo?.snapshots ?? crudo ?? {};
    const porFecha = {};

    for (const [occ, snap] of Object.entries(snapshots)) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        if (meta.tipo !== 'CALL') continue;
        const dias = diasHasta(meta.fecha_vencimiento);
        if (dias < VENTANA_IV.desde || dias > VENTANA_IV.hasta) continue;
        const iv = Number(snap?.impliedVolatility);
        (porFecha[meta.fecha_vencimiento] ??= []).push({
            occ,
            strike: meta.strike,
            fecha_vencimiento: meta.fecha_vencimiento,
            dias,
            iv: Number.isFinite(iv) ? iv : null,
        });
    }

    const candidatos = Object.values(porFecha)
        .map((calls) => {
            // ATM = strike más cercano al spot; en empate, el que sí tenga IV
            const distanciaMin = Math.min(...calls.map((c) => Math.abs(c.strike - spot)));
            const atm = calls
                .filter((c) => Math.abs(c.strike - spot) === distanciaMin)
                .find((c) => c.iv > 0);
            if (!atm) return null;
            return { ...atm, strikes: [...new Set(calls.map((c) => c.strike))].sort((a, b) => a - b) };
        })
        .filter(Boolean)
        .sort((a, b) => Math.abs(a.dias - VENTANA_IV.objetivo) - Math.abs(b.dias - VENTANA_IV.objetivo));

    if (candidatos.length === 0) return null;
    const { iv, strike, fecha_vencimiento, occ, strikes } = candidatos[0];
    return { iv, strike, fecha_vencimiento, occ, strikes };
};

// Rango de strikes = precio × 0.90 a precio × 1.10 (± MARGEN_STRIKE).
const pedirIV = async (a, broker) => {
    const crudo = await getBroker(broker).obtenerCadena(a.ticker, {
        vencimiento_desde: fechaEnDias(VENTANA_IV.desde),
        vencimiento_hasta: fechaEnDias(VENTANA_IV.hasta),
        tipo: 'CALL',
        strike_gte: r2(a.spot * (1 - MARGEN_STRIKE)),
        strike_lte: r2(a.spot * (1 + MARGEN_STRIKE)),
    });
    return ivCallATM(crudo, a.spot);
};

// La IV confirma (o no) la variante candidata. Devuelve null si confirma, o la razón del descarte.
const razonSiNoConfirma = (a) => {
    if (a.candidata === 'BACKSPREAD' && !(a.iv.iv < a.hv20)) {
        return `BACKSPREAD: IV ${pct(a.iv.iv)} mayor o igual que HV20 ${pct(a.hv20)}`;
    }
    if (a.candidata === 'RATIO' && !(a.iv.iv > a.hv20)) {
        return `RATIO: IV ${pct(a.iv.iv)} menor o igual que HV20 ${pct(a.hv20)}`;
    }
    return null;
};

// ---------- Armado de la recomendación ----------

// K1 y K2 (k1 < k2, calls) para el vencimiento de la IV. Se usan los strikes que existen en la cadena ya descargada
// para ese vencimiento: K1 = el más cercano al spot, K2 = el más cercano a spot·1.05 por encima de K1.
// Respaldo PROVISIONAL si la cadena no tiene un strike por encima de K1: floor(spot·1.05), al menos floor(K1) + 1.
// (La selección fina de strikes por delta/liquidez es una corrección posterior.)
// elegirStrikes [Equipo]: K1 = strike más cercano al precio; K2 = el más cercano a precio × 1.05 (5 % arriba) y mayor que K1.
//   EJ: precio 100 → K1 100, K2 105.
export const elegirStrikes = (spot, strikes = []) => {
    const lista = strikes.filter((k) => Number.isFinite(k) && k > 0);
    const masCercano = (objetivo, xs) =>
        xs.reduce((mejor, k) => (mejor == null || Math.abs(k - objetivo) < Math.abs(mejor - objetivo) ? k : mejor), null);

    const k1 = masCercano(spot, lista) ?? Math.floor(spot);
    const k2 = masCercano(spot * 1.05, lista.filter((k) => k > k1)) ??
        Math.max(Math.floor(spot * 1.05), Math.floor(k1) + 1);
    return { k1, k2, desde_cadena: lista.includes(k1) && lista.includes(k2) };
};

// armarEmpresa: diferencia = HV20 − IV (positiva en BACKSPREAD = IV barata; negativa en RATIO = IV cara).
//   Ratio 1:2 y tasa 5 % [Equipo] en el body listo para guardar.
const armarEmpresa = (a) => {
    const { ticker, spot, hv5, hv20, iv, candidata: variante } = a;
    const diferencia = hv20 - iv.iv; // con signo: + en BACKSPREAD, − en RATIO
    const { k1, k2, desde_cadena } = elegirStrikes(spot, iv.strikes);
    const esBack = variante === 'BACKSPREAD';

    return {
        ticker,
        variante,
        spot: r2(spot),
        hv_20d: enPct(hv20),
        hv_5d: enPct(hv5),
        iv: enPct(iv.iv),
        diferencia_hv_iv: enPct(diferencia),
        vencimiento_iv: iv.fecha_vencimiento,
        strike_iv: iv.strike,
        // BACKSPREAD: VENTA 1 en K1 y COMPRA 2 en K2.  RATIO: COMPRA 1 en K1 y VENTA 2 en K2.
        strike_compra: esBack ? k2 : k1,
        strike_venta: esBack ? k1 : k2,
        strikes_de_cadena: desde_cadena,
        motivo: esBack
            ? `IV ${pct(iv.iv)} menor que HV20 ${pct(hv20)} (${pts(diferencia)}) y HV5 ${pct(hv5)} > HV20: volatilidad barata y en aumento.`
            : `IV ${pct(iv.iv)} mayor que HV20 ${pct(hv20)} (${pts(diferencia)}) y HV5 ${pct(hv5)} < HV20: volatilidad cara y bajando.`,
        body_para_guardar: {
            ticker,
            variante,
            tipo: 'CALL',
            k1,
            k2,
            // construirPiernasRatio: `corto` = cantidad de la pata en K1, `largo` = cantidad de la pata en K2
            ratio: { corto: 1, largo: 2 },
            mercado: {
                precio_subyacente: spot,
                fecha_vencimiento: iv.fecha_vencimiento, // el mismo vencimiento de la cadena donde se leyó la IV
                volatilidad: hv20,
                tasa_libre_riesgo: 0.05,
            },
        },
    };
};

// recomendarRatio: etapa 1 (velas) → noticias (RATIO vende volatilidad: se descarta con noticias fuertes) → etapa 2 (IV real)
//   → dentro de cada variante, primero las de mayor |HV20 − IV| (más "error de precio" de la volatilidad).
export const recomendarRatio = async (datos) => {
    const { universo = [], spots = {}, barras = {}, noticias } = datos ?? {};
    const broker = datos?.broker ?? 'alpaca';
    const descartadas = [];

    // Etapa 1: solo barras, sin llamar al broker
    const pasan = [];
    for (const ticker of universo) {
        const r = evaluarVolatilidad(ticker, spots[ticker], barras[ticker]);
        if (r.razon) {
            descartadas.push(r);
            continue;
        }
        // RATIO vende volatilidad: si hay noticias fuertes, el mismo filtro que usa
        // Wheel lo descarta ANTES de pedir la cadena. BACKSPREAD compra volatilidad.
        if (r.candidata === 'RATIO' && noticias?.[ticker]) {
            const efecto = efectoEnEstrategia(noticias[ticker], 'ratio');
            if (efecto.accion === 'DESCARTAR') {
                descartadas.push({ ticker, razon: `RATIO: ${efecto.motivo}` });
                continue;
            }
        }
        pasan.push(r);
    }
    const { finalistas, fuera } = elegirFinalistas(pasan);
    for (const a of fuera) {
        descartadas.push({
            ticker: a.ticker,
            razon: `${a.candidata}: fuera de las ${FINALISTAS} finalistas (|HV5 − HV20| / HV20 = ${pct(a.tendencia)})`,
        });
    }

    // Etapa 2: IV del call ATM, máximo CONCURRENCIA cadenas a la vez
    const evaluadas = await enLotes(finalistas, CONCURRENCIA, async (a) => {
        try {
            return { ...a, iv: await pedirIV(a, broker) };
        } catch (error) {
            console.error(`recomendarRatio: falló la cadena de ${a.ticker}:`, error?.message ?? error);
            return { ...a, error: true };
        }
    });

    const confirmadas = { BACKSPREAD: [], RATIO: [] };
    for (const a of evaluadas) {
        if (a.error) {
            descartadas.push({ ticker: a.ticker, razon: `${a.candidata}: no se pudo obtener la cadena de opciones` });
            continue;
        }
        if (!a.iv) {
            descartadas.push({
                ticker: a.ticker,
                razon: `${a.candidata}: sin IV disponible (ningún call ATM con IV entre ${VENTANA_IV.desde} y ${VENTANA_IV.hasta} días)`,
            });
            continue;
        }
        const razon = razonSiNoConfirma(a);
        if (razon) descartadas.push({ ticker: a.ticker, razon });
        else confirmadas[a.candidata].push(a);
    }

    // Dentro de cada variante: mayor |HV20 − IV| primero, hasta TOP por variante
    const por_variante = {};
    for (const v of VARIANTES) {
        const orden = confirmadas[v].sort((a, b) => Math.abs(b.hv20 - b.iv.iv) - Math.abs(a.hv20 - a.iv.iv));
        for (const a of orden.slice(TOP)) {
            descartadas.push({
                ticker: a.ticker,
                razon: `${v}: cumple pero quedó fuera de las ${TOP} mejores (|HV20 − IV| = ${Math.abs((a.hv20 - a.iv.iv) * 100).toFixed(2)} pts)`,
            });
        }
        por_variante[v] = orden.slice(0, TOP).map(armarEmpresa);
    }

    return {
        criterio:
            `CALLs con HV20 de al menos ${enPct(HV_MIN)}% e IV del call ATM (~${VENTANA_IV.objetivo} días). ` +
            'BACKSPREAD (comprar volatilidad barata y en aumento): IV < HV20 y HV5 > HV20. ' +
            'RATIO (vender volatilidad cara y bajando): IV > HV20 y HV5 < HV20. ' +
            `Empates descartados. Hasta ${TOP} por variante, ordenadas por |HV20 − IV|.`,
        empresas: [...por_variante.BACKSPREAD, ...por_variante.RATIO],
        por_variante,
        descartadas,
    };
};