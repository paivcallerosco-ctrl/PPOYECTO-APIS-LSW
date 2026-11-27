// =====================================================================================================
// ARCHIVO: services/wheelRecomendar.service.js  →  TOP 5 EMPRESAS PARA THE WHEEL (VENDER UN PUT)
// QUÉ HACE: en 2 etapas escoge empresas y el put exacto a vender:
//   Etapa 1 (sin internet): volatilidad, capital, noticias y técnico → descarta las malas.
//   Etapa 2 (solo 10 finalistas): pide la cadena real y escoge el put de delta ≈ 0.30 a 30-45 días.
// POR QUÉ 2 ETAPAS: pedir la cadena de 500 empresas tardaría mucho y gastaría el límite de peticiones de Alpaca.
// =====================================================================================================
// Recomendación de The Wheel para GET /recomendaciones: las 5 mejores empresas para vender un put en efectivo,
// cada una con el contrato real ya escogido (delta ≈ 0.30, vencimiento a 30-45 días).
// Funciona en dos etapas para gastar pocas llamadas a Alpaca:
//   1. Con las barras diarias (ya descargadas en lote) se calcula la volatilidad histórica de 20 días y se
//      descartan las que no caben en el poder de compra o se mueven demasiado.
//   2. Solo a las FINALISTAS se les pide la cadena de puts y se escoge el put con delta más cercana a −0.30.
// Se ordenan por rendimiento anualizado de la prima sobre el colateral, ajustado por noticias:
// con noticias fuertes o negativas la empresa se descarta (vender un put antes de un movimiento brusco es arriesgado),
// y también con tendencia bajista fuerte (ADX ≥ 25): el put probablemente se asigne con pérdida.
import { getBrokerDatos as getBroker } from './brokers/index.js'; // cadena completa (precio teórico si falta cotización)
import { leerOCC } from '../utils/occ.js';
import { efectoEnEstrategia } from './noticias.service.js';
import { efectoTecnicoEnEstrategia } from '../quant/resumenTecnico.js';
import { volatilidadRealizada } from '../quant/volatilidad.js';

// NÚMEROS [Práctica / Equipo]:
//   TOP 5 = se muestran 5; FINALISTAS 10 = a cuántas se les pide la cadena; CONCURRENCIA 4 = cadenas pedidas a la vez.
//   MIN_BARRAS 21 = 20 rendimientos diarios para la volatilidad de 20 días (un mes bursátil).
//   HV_MAX 0.80 = 80 % anual: más que eso, la acción se mueve tanto que el put se asigna con pérdida muy seguido.
//   VENTANA 30-45 días (objetivo 35) [Práctica]: la zona donde el theta (desgaste diario) acelera y aún hay prima buena.
//   DELTA 0.20-0.40 (objetivo 0.30) [Práctica]: delta 0.30 ≈ 30 % de probabilidad de terminar en el dinero (asignación).
//   SPREAD_MAX 0.20 = (ask − bid) / mid ≤ 20 %: si el spread es más grande, se pierde mucho al entrar y salir.
//   MULTIPLICADOR 100 = acciones por contrato.
const TOP = 5;
// FINALISTAS 10 = las primeras que se revisan; si no salen 5 recomendadas, se siguen revisando de 4 en 4 hasta
// MAX_REVISAR (antes solo se revisaban 10 y, si las 10 fallaban, el Wheel salía vacío aunque hubiera 250 candidatas).
const FINALISTAS = 10;
const MAX_REVISAR = 40;          // tope de cadenas pedidas por actualización (cuida el límite por minuto de Alpaca)
const CONCURRENCIA = 4;          // cadenas que se piden a Alpaca a la vez
const MIN_BARRAS = 21;           // para la volatilidad de 20 días
const HV_MAX = 0.80;             // arriba de 80% anual es demasiado riesgo de asignación con pérdida
const VENTANA = { desde: 30, hasta: 45, objetivo: 35 }; // días al vencimiento (lo ideal)
// Búsqueda más amplia [Equipo]: muchas acciones solo tienen vencimientos MENSUALES (tercer viernes). Hay semanas en que
// ninguno cae entre 30 y 45 días (ej. hoy 26-nov: 18-dic = 22 días y 15-ene = 50 días) y el Wheel no encontraba nada.
// Se buscan de 21 a 60 días y se prefiere el que cae en la ventana ideal; si no hay, el más cercano a 35 días.
const BUSQUEDA = { desde: 21, hasta: 60 };
const DELTA = { min: 0.20, max: 0.40, objetivo: 0.30 };  // |delta| del put
const SPREAD_MAX = 0.20;         // (ask − bid) / mid
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const MULTIPLICADOR = 100;

const r2 = (x) => Number(Number(x).toFixed(2));
const fechaEnDias = (dias) => new Date(Date.now() + dias * MS_POR_DIA).toISOString().slice(0, 10);
const diasHasta = (fecha) => (new Date(fecha).getTime() - Date.now()) / MS_POR_DIA;

// Volatilidad histórica anualizada de 20 días (core quant/volatilidad.js); exige los 20 rendimientos completos
// [Volatilidad histórica] HV20 = desviación estándar de los 20 rendimientos diarios × √252 (anualizada). Ver quant/volatilidad.js.
const volatilidad20 = (barras) => {
    const cierres = (barras ?? []).map((b) => b.c).filter(Number.isFinite);
    return volatilidadRealizada(cierres, MIN_BARRAS - 1, MIN_BARRAS - 1);
};

// Liquidez: volumen promedio en dólares de los últimos 20 días (cierre × volumen). Las acciones con poco volumen tienen
// opciones con spreads enormes (30-80 %), así que no sirve mandarlas primero a la etapa 2.
const volumenDolares20 = (barras) => {
    const u = (barras ?? []).slice(-20).filter((b) => Number.isFinite(b?.c) && Number.isFinite(b?.v));
    return u.length ? u.reduce((s, b) => s + b.c * b.v, 0) / u.length : 0;
};

// Puts de la cadena con precio real y delta
// leerPuts: solo puts con bid > 0, ask ≥ bid y delta conocida. mid = (bid + ask) / 2.
const leerPuts = (crudo) => {
    const salida = [];
    for (const [occ, snap] of Object.entries(crudo?.snapshots ?? {})) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        if (meta.tipo !== 'PUT') continue;
        const bid = Number(snap?.latestQuote?.bp);
        const ask = Number(snap?.latestQuote?.ap);
        const delta = Number(snap?.greeks?.delta);
        if (!(bid > 0) || !(ask >= bid) || !Number.isFinite(delta)) continue;
        salida.push({ occ, ...meta, bid, ask, mid: (bid + ask) / 2, delta, iv: Number(snap?.impliedVolatility) || null });
    }
    return salida;
};

// El mejor put de una empresa: |delta| en el rango, fuera del dinero, spread aceptable y que quepa en el poder de compra
// mejorPut: put fuera del dinero (strike < precio), |delta| entre 0.20 y 0.40, spread ≤ 20 % y colateral que quepa.
//   Colateral = (strike − bid) × 100. Desempate: el más cercano a delta 0.30 y luego a 35 días.
//   Vencimiento entre 21 y 60 días; primero los de la ventana ideal (30-45), luego delta más cercana a 0.30 y luego
//   días más cercanos a 35.
const enVentana = (p) => { const d = diasHasta(p.fecha_vencimiento); return d >= VENTANA.desde - 1 && d <= VENTANA.hasta; };
const mejorPut = (puts, spot, poderCompra) => {
    const aceptables = puts
        .filter((p) => p.strike < spot)
        .filter((p) => { const d = diasHasta(p.fecha_vencimiento); return d >= BUSQUEDA.desde - 1 && d <= BUSQUEDA.hasta; })
        .filter((p) => Math.abs(p.delta) >= DELTA.min && Math.abs(p.delta) <= DELTA.max)
        .filter((p) => (p.ask - p.bid) / p.mid <= SPREAD_MAX)
        .filter((p) => poderCompra == null || (p.strike - p.bid) * MULTIPLICADOR <= poderCompra)
        .sort((a, b) => (Number(enVentana(b)) - Number(enVentana(a)))
            || (Math.abs(Math.abs(a.delta) - DELTA.objetivo) - Math.abs(Math.abs(b.delta) - DELTA.objetivo))
            || (Math.abs(diasHasta(a.fecha_vencimiento) - VENTANA.objetivo) - Math.abs(diasHasta(b.fecha_vencimiento) - VENTANA.objetivo)));
    return aceptables[0] ?? null;
};

// Por qué no hubo put (para que el motivo diga la causa real y no siempre lo mismo)
const motivoSinPut = (puts, spot) => {
    const fuera = puts.filter((p) => p.strike < spot);
    const conDias = fuera.filter((p) => { const d = diasHasta(p.fecha_vencimiento); return d >= BUSQUEDA.desde - 1 && d <= BUSQUEDA.hasta; });
    if (!conDias.length) return `Sin vencimientos con precio entre ${BUSQUEDA.desde} y ${BUSQUEDA.hasta} días.`;
    const conDelta = conDias.filter((p) => Math.abs(p.delta) >= DELTA.min && Math.abs(p.delta) <= DELTA.max);
    if (!conDelta.length) return `Sin put con delta ${DELTA.min}-${DELTA.max} entre ${BUSQUEDA.desde} y ${BUSQUEDA.hasta} días.`;
    const menor = Math.min(...conDelta.map((p) => (p.ask - p.bid) / p.mid));
    return `Opciones poco líquidas: el spread más chico con delta ${DELTA.min}-${DELTA.max} es ${(menor * 100).toFixed(0)}% (máximo ${SPREAD_MAX * 100}%).`;
};

// Ejecuta fn sobre la lista con a lo más `n` a la vez
// enLotes: corre la función de 4 en 4 (lotes) para no saturar a Alpaca.
const enLotes = async (lista, n, fn) => {
    const salida = [];
    for (let i = 0; i < lista.length; i += n) {
        salida.push(...(await Promise.all(lista.slice(i, i + n).map(fn))));
    }
    return salida;
};

export const recomendarWheel = async (datos) => {
    const { universo, spots, barras, poder_compra: poderCompra, noticias, tecnico } = datos;
    const descartadas = [];

    // Etapa 1: volatilidad y capital (sin llamar a Alpaca)
    const etapa1 = [];
    for (const ticker of universo) {
        const spot = Number(spots?.[ticker]);
        const hv = volatilidad20(barras?.[ticker]);
        if (!(spot > 0) || hv === null) {
            descartadas.push({ ticker, motivo: 'Sin precio o sin 20 días de historial.' });
            continue;
        }
        // × 100 para mostrar la volatilidad en porcentaje (0.85 → 85 %).
        if (hv > HV_MAX) {
            descartadas.push({ ticker, motivo: `Volatilidad de ${(hv * 100).toFixed(1)}%: demasiado riesgo de asignación con pérdida.` });
            continue;
        }
        // Un put con delta 0.30 suele estar ~5-10% abajo del precio: si ni el 90% del precio cabe, no hay put que quepa
        // Filtro rápido: el put de delta 0.30 suele estar 5-10 % abajo del precio; si ni el 90 % del precio × 100 cabe en tu dinero, ningún put cabe.
        if (poderCompra != null && spot * 0.9 * MULTIPLICADOR > poderCompra) {
            descartadas.push({ ticker, motivo: `El colateral de un put (~$${Math.round(spot * 0.9 * MULTIPLICADOR)}) supera tu poder de compra ($${r2(poderCompra)}).` });
            continue;
        }
        // Noticias: si las hay y son fuertes (o negativas), no conviene vender el put ahora
        const resumenNoticias = noticias?.[ticker] ?? null;
        const efecto = noticias ? efectoEnEstrategia(resumenNoticias, 'wheel') : null;
        if (efecto?.accion === 'DESCARTAR') {
            descartadas.push({ ticker, motivo: efecto.motivo, titular: resumenNoticias?.titulares?.[0]?.titular ?? null });
            continue;
        }
        // Técnico: con tendencia bajista fuerte no conviene vender el put
        const resumenTecnico = tecnico?.[ticker] ?? null;
        const efectoTec = tecnico ? efectoTecnicoEnEstrategia(resumenTecnico, 'wheel') : null;
        if (efectoTec?.accion === 'DESCARTAR') {
            descartadas.push({ ticker, motivo: efectoTec.motivo });
            continue;
        }
        etapa1.push({ ticker, spot, hv, liquidez: volumenDolares20(barras?.[ticker]), resumenNoticias, efecto, resumenTecnico, efectoTec });
    }

    // Orden para la etapa 2 [Equipo]: 50 % volatilidad (más HV = más prima) + 50 % liquidez (volumen en dólares).
    // Antes solo por HV: pasaban las 10 más brincadoras, casi siempre empresas chicas con spreads de 30-80 %, y las 10
    // se descartaban. Con la liquidez, primero se revisan las que sí tienen opciones negociables.
    const lugar = (lista, valor) => {
        const orden = [...lista].sort((a, b) => valor(a) - valor(b));
        return new Map(orden.map((x, i) => [x, lista.length > 1 ? i / (lista.length - 1) : 1]));
    };
    const rHv = lugar(etapa1, (x) => x.hv);
    const rLiq = lugar(etapa1, (x) => x.liquidez);
    const candidatas = etapa1
        .sort((a, b) => (0.5 * rHv.get(b) + 0.5 * rLiq.get(b)) - (0.5 * rHv.get(a) + 0.5 * rLiq.get(a)))
        .slice(0, MAX_REVISAR);
    const broker = getBroker('alpaca');

    // Etapa 2: cadena real de puts. Se empieza con FINALISTAS y, si no se juntan TOP con put válido, se siguen
    // revisando de CONCURRENCIA en CONCURRENCIA hasta MAX_REVISAR.
    const revisar = async (f) => {
        try {
            const crudo = await broker.obtenerCadena(f.ticker, {
                vencimiento_desde: fechaEnDias(BUSQUEDA.desde),
                vencimiento_hasta: fechaEnDias(BUSQUEDA.hasta),
                tipo: 'PUT',
                strike_lte: Math.floor(f.spot),
            });
            const puts = leerPuts(crudo);
            const put = mejorPut(puts, f.spot, poderCompra);
            if (!put) return { ...f, motivo: motivoSinPut(puts, f.spot) };
            return { ...f, put };
        } catch (error) {
            return { ...f, motivo: `No se pudo leer la cadena (${error.message}).` };
        }
    };
    const resultados = await enLotes(candidatas.slice(0, FINALISTAS), CONCURRENCIA, revisar);
    let siguiente = FINALISTAS;
    while (resultados.filter((r) => r.put).length < TOP && siguiente < candidatas.length) {
        resultados.push(...(await enLotes(candidatas.slice(siguiente, siguiente + CONCURRENCIA), CONCURRENCIA, revisar)));
        siguiente += CONCURRENCIA;
    }

    const empresas = [];
    for (const r of resultados) {
        if (!r.put) {
            descartadas.push({ ticker: r.ticker, motivo: r.motivo });
            continue;
        }
        const { put } = r;
        // FÓRMULAS (por contrato):
        //   prima = el mayor entre mid y bid.
        //   rendimiento anualizado = (prima / strike) × (365 / días).  EJ: prima 1.50, strike 95, 35 días → 0.0158 × 10.43 = 16.5 % anual.
        //   punto de equilibrio = strike − prima (abajo de ahí empiezas a perder).
        //   colchón % = (1 − equilibrio / precio) × 100 = cuánto puede bajar la acción antes de perder.
        //   probabilidad de asignación ≈ |delta| × 100 (aproximación usual: delta 0.30 ≈ 30 %).
        const dias = Math.max(diasHasta(put.fecha_vencimiento), 1);
        const prima = Math.max(r2(put.mid), r2(put.bid));
        const colateral = (put.strike - put.bid) * MULTIPLICADOR; // lo que aparta Alpaca
        const rendimiento = (prima / put.strike) * (365 / dias);

        empresas.push({
            ticker: r.ticker,
            spot: r2(r.spot),
            hv_20d: r2(r.hv * 100),
            simbolo_occ: put.occ,
            strike: put.strike,
            fecha_vencimiento: put.fecha_vencimiento,
            dias_al_vencimiento: Math.round(dias),
            delta: Number(put.delta.toFixed(3)),
            probabilidad_asignacion: r2(Math.abs(put.delta) * 100),
            bid: put.bid,
            ask: put.ask,
            prima_sugerida: prima,
            colateral: r2(colateral),
            rendimiento_anualizado: r2(rendimiento * 100),
            punto_equilibrio: r2(put.strike - prima),
            colchon_pct: r2((1 - (put.strike - prima) / r.spot) * 100),
            // Puntaje para ordenar: rendimiento anualizado × factor de noticias × factor técnico (1 si no hay efecto)
            // puntaje = rendimiento anualizado % × factor de noticias × factor técnico (cada factor es 1 si no hay efecto).
            puntaje: r2(rendimiento * 100 * (r.efecto?.factor ?? 1) * (r.efectoTec?.factor ?? 1)),
            noticias: r.efecto
                ? {
                    nivel: r.resumenNoticias?.nivel ?? 'SIN_NOTICIAS',
                    eventos: r.resumenNoticias?.eventos ?? [],
                    tono: r.resumenNoticias?.tono ?? 'NEUTRO',
                    efecto: r.efecto.accion,
                    motivo: r.efecto.motivo,
                    titulares: r.resumenNoticias?.titulares ?? [],
                }
                : null,
            tecnico: r.efectoTec
                ? {
                    sesgo: r.resumenTecnico?.sesgo ?? 'SIN_DATOS',
                    puntaje: r.resumenTecnico?.puntaje ?? null,
                    fuerza_tendencia: r.resumenTecnico?.fuerza_tendencia ?? null,
                    rsi14: r.resumenTecnico?.indicadores?.rsi14?.valor ?? null,
                    efecto: r.efectoTec.accion,
                    motivo: r.efectoTec.motivo,
                }
                : null,
            motivo: `Put ${put.strike} a ${Math.round(dias)} días${enVentana(put) ? '' : ` (no hay vencimiento entre ${VENTANA.desde} y ${VENTANA.hasta} días; es el más cercano)`}, delta ${Math.abs(put.delta).toFixed(2)}: `
                + `cobras $${r2(prima * MULTIPLICADOR)} por contrato (${(rendimiento * 100).toFixed(1)}% anual) `
                + `y compras las acciones solo si baja de $${r2(put.strike - prima)}.`,
            body_para_guardar: {
                ticker: r.ticker,
                tipo_operacion: 'CASH_SECURED_PUT',
                strike: put.strike,
                fecha_vencimiento: put.fecha_vencimiento,
                prima_cobrada: prima,
                contratos: 1,
            },
        });
    }

    empresas.sort((a, b) => b.puntaje - a.puntaje);

    return {
        criterio: `Put con delta ≈ ${DELTA.objetivo} (${DELTA.min}-${DELTA.max}) a ${VENTANA.desde}-${VENTANA.hasta} días `
            + `(si no hay vencimiento ahí, el más cercano entre ${BUSQUEDA.desde} y ${BUSQUEDA.hasta}), spread ≤ ${SPREAD_MAX * 100}%, `
            + 'fuera del dinero, que quepa en tu poder de compra, sin noticias fuertes o negativas y sin tendencia bajista fuerte; '
            + 'ordenadas por rendimiento anualizado de la prima ajustado por noticias y por técnico.',
        empresas: empresas.slice(0, TOP),
        descartadas,
    };
};