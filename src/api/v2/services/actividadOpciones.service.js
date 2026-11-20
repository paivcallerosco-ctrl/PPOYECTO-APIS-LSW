// =====================================================================================================
// ARCHIVO: services/actividadOpciones.service.js  →  ACTIVIDAD INUSUAL DE OPCIONES
// QUÉ HACE: busca contratos donde hoy se negoció MÁS de lo que había abierto (señal de que alguien apostó fuerte).
// POR QUÉ: el "flujo institucional" de verdad (sweeps) necesita el feed OPRA, que es de pago; esto es la versión gratis.
// IDEA EN UNA LÍNEA: si un contrato tenía 500 abiertos (open interest) y hoy se movieron 1,200 → ratio 2.4 → inusual.
// =====================================================================================================
// Actividad inusual de opciones: contratos donde el volumen del día es grande comparado con el open interest
// (volumen / OI ≥ 1 y al menos 100 contratos). Los contratos sin open interest reportado no se cuentan como inusuales:
// sin ese dato no se puede comparar (se informan aparte como sin_open_interest). Sustituye al "flujo institucional" (sweeps), que necesita el feed
// OPRA de pago. Datos: volumen de los snapshots (Alpaca Data API) + open interest (Alpaca Trading API).
import boom from '@hapi/boom';
import { etiquetaBroker, getBroker } from './brokers/index.js';
import * as datos from './brokers/alpaca.datos.js';
import { leerOCC } from '../utils/occ.js';

// TICKER_VALIDO: empieza con letra, luego letras o punto (BRK.B), máximo 10 caracteres.
const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
// DIA = 86,400,000 ms = 24 h × 60 min × 60 s × 1000 ms (un día en milisegundos, para sumar días a una fecha).
const DIA = 86400000;
// MIN_VOLUMEN = 100 contratos [Equipo]: con menos, un ratio alto es ruido (2 negociados / 1 abierto = 2, pero no dice nada).
export const MIN_VOLUMEN = 100;
// MIN_RATIO = 1 [Equipo]: volumen de hoy ≥ todo lo que estaba abierto. Es el corte típico de los "unusual options activity".
export const MIN_RATIO = 1;
// Umbrales de las RAZONES que se muestran en cada flecha de la gráfica (por qué se marcó el contrato) [Equipo]:
//   RATIO_FUERTE = 5: volumen ≥ 5 veces lo abierto = apuesta muy por encima de lo normal.
//   VECES_PROMEDIO = 5: volumen ≥ 5 veces el promedio de los contratos que operaron hoy en la cadena.
//   BLOQUE_GRANDE = 1,000 contratos en el día (= 100,000 acciones de exposición).
//   PRIMA_GRANDE = $1,000,000 de prima negociada en el día.
//   DIAS_CORTO = 7: vence en una semana o menos = apuesta de muy corto plazo.
export const RATIO_FUERTE = 5;
export const VECES_PROMEDIO = 5;
export const BLOQUE_GRANDE = 1000;
export const PRIMA_GRANDE = 1_000_000;
export const DIAS_CORTO = 7;
const iso = (d) => d.toISOString().slice(0, 10);
// r2: redondea a 2 decimales. x × 100 → redondea → ÷ 100 (ej. 2.456 → 245.6 → 246 → 2.46).
const r2 = (x) => Math.round(x * 100) / 100;
const miles = (x) => Math.round(x).toLocaleString('en-US');

// FUENTES de cada criterio (el profesor pidió de dónde sale cada uno). Se dicen tal cual en pantalla:
//   ESTANDAR = definición o convención conocida del mercado; EQUIPO = calibración nuestra (se puede ajustar).
export const FUENTES = {
    VOLUMEN_OI: {
        fuente: 'ESTANDAR',
        regla: `Convención común de los screeners de "actividad inusual de opciones": el volumen del día supera al open interest (entró dinero nuevo al contrato). El mínimo de ${MIN_VOLUMEN} contratos y el corte de ${MIN_RATIO}× son calibración del equipo.`,
    },
    RATIO_FUERTE: { fuente: 'EQUIPO', regla: `volumen ≥ ${RATIO_FUERTE} × open interest = muy por encima de lo abierto (calibración del equipo).` },
    VS_PROMEDIO: { fuente: 'EQUIPO', regla: `volumen ≥ ${VECES_PROMEDIO} × el promedio de los contratos que operaron hoy en la cadena (calibración del equipo).` },
    VOLUMEN_GRANDE: { fuente: 'EQUIPO', regla: `volumen del día ≥ ${miles(BLOQUE_GRANDE)} contratos (= ${miles(BLOQUE_GRANDE * 100)} acciones; 1 contrato = 100 acciones es el estándar de la OCC). El corte es del equipo.` },
    PRIMA_GRANDE: { fuente: 'EQUIPO', regla: `prima negociada = volumen × precio medio × 100 ≥ $${miles(PRIMA_GRANDE)} (calibración del equipo).` },
    VENCE_PRONTO: { fuente: 'EQUIPO', regla: `vence en ${DIAS_CORTO} días o menos = apuesta de muy corto plazo (calibración del equipo).` },
    NO_ESTANDAR: { fuente: 'ESTANDAR', regla: 'OCC: un contrato estándar entrega 100 acciones (multiplicador 100). Los contratos ajustados por splits, fusiones o dividendos especiales entregan otra cantidad; Alpaca lo dice en size / multiplier.' },
};

// razonesInusualDetalle: POR QUÉ un contrato inusual se marcó, cada razón con su fuente y su regla.
// Siempre trae la de volumen / OI (es la regla que lo hace inusual) y suma las demás que cumpla.
// promedio = volumen promedio de la cadena; hoy = 'aaaa-mm-dd'.
export const razonesInusualDetalle = (c, promedio, hoy) => {
    const out = [{ texto: `volumen ${r2(c.ratio).toFixed(1)}× el open interest`, ...FUENTES.VOLUMEN_OI }];
    if (c.ratio >= RATIO_FUERTE) out.push({ texto: `muy por encima de lo abierto (≥ ${RATIO_FUERTE}×)`, ...FUENTES.RATIO_FUERTE });
    if (promedio > 0 && c.volumen >= VECES_PROMEDIO * promedio) out.push({ texto: `volumen alto vs promedio de la cadena (${(c.volumen / promedio).toFixed(1)}×)`, ...FUENTES.VS_PROMEDIO });
    if (c.volumen >= BLOQUE_GRANDE) out.push({ texto: `volumen grande: ${miles(c.volumen)} contratos en el día`, ...FUENTES.VOLUMEN_GRANDE });
    if (c.prima_total != null && c.prima_total >= PRIMA_GRANDE) out.push({ texto: `prima negociada ≈ $${miles(c.prima_total)} (dinero grande)`, ...FUENTES.PRIMA_GRANDE });
    if (hoy && c.fecha_vencimiento) {
        const dias = Math.round((Date.parse(`${c.fecha_vencimiento}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / DIA);
        if (dias >= 0 && dias <= DIAS_CORTO) out.push({ texto: `vence en ${dias} día${dias === 1 ? '' : 's'} (apuesta de corto plazo)`, ...FUENTES.VENCE_PRONTO });
    }
    // Contrato que NO entrega 100 acciones (ajustado): "el contrato no tenía las 100 acciones correspondientes"
    if (c.tamano != null && c.tamano !== 100) out.push({ texto: `contrato no estándar: entrega ${c.tamano} acciones por contrato (no 100)`, ...FUENTES.NO_ESTANDAR });
    return out;
};

// razonesInusual: solo los textos (compatibilidad con quien ya leía razones[]).
export const razonesInusual = (c, promedio, hoy) => razonesInusualDetalle(c, promedio, hoy).map((r) => r.texto);

/**
 * Cálculo puro. contratos = [{ occ, tipo, strike, fecha_vencimiento, volumen, open_interest, prima }].
 * Regresa el resumen (volumen y OI de calls/puts, put/call) y los contratos inusuales ordenados por volumen/OI.
 */
// calcularActividad (cálculo puro, sin internet: por eso se puede probar con datos inventados).
// FÓRMULAS:
//   ratio        = volumen / open_interest      (si no hay OI: Infinity si hubo volumen, 0 si no)
//   prima_total  = volumen × prima × 100        (× 100 porque cada contrato de opciones = 100 acciones)
//   put_call     = volumen de puts / volumen de calls  (> 1 = más gente comprando protección; < 1 = más apuestas al alza)
// EJEMPLO: 300 contratos a $1.50 → 300 × 1.50 × 100 = $45,000 de prima pagada ese día.
// VARIABLES: vol = volumen del día, oi = open interest, volCall / volPut = sumas por tipo.
// hoy (opcional, 'aaaa-mm-dd') = para la razón "vence pronto".
export const calcularActividad = (contratos, hoy = null) => {
    const lista = (contratos ?? []).map((c) => {
        const vol = Number(c.volumen) || 0;
        const oi = Number(c.open_interest) || 0;
        const ratio = oi > 0 ? vol / oi : (vol > 0 ? Infinity : 0);
        return { ...c, volumen: vol, open_interest: oi, ratio, prima_total: c.prima != null ? r2(vol * Number(c.prima) * 100) : null };
    });
    const suma = (tipo, campo) => lista.filter((c) => c.tipo === tipo).reduce((s, c) => s + c[campo], 0);
    const volCall = suma('CALL', 'volumen');
    const volPut = suma('PUT', 'volumen');
    // Promedio de volumen de los contratos que sí operaron hoy (para la razón "volumen alto vs promedio")
    const operados = lista.filter((c) => c.volumen > 0);
    const promedio = operados.length ? operados.reduce((s, c) => s + c.volumen, 0) / operados.length : 0;
    // Inusual = volumen ≥ 100 Y con OI reportado Y ratio ≥ 1. Se ordena del ratio más alto al más bajo (empate: más volumen).
    const inusuales = lista
        .filter((c) => c.volumen >= MIN_VOLUMEN && c.open_interest > 0 && c.ratio >= MIN_RATIO)
        .sort((a, b) => b.ratio - a.ratio || b.volumen - a.volumen)
        .map((c) => {
            const detalle = razonesInusualDetalle(c, promedio, hoy);
            return { ...c, ratio: r2(c.ratio), razones: detalle.map((r) => r.texto), razones_detalle: detalle };
        });
    return {
        volumen_calls: volCall,
        volumen_puts: volPut,
        open_interest_calls: suma('CALL', 'open_interest'),
        open_interest_puts: suma('PUT', 'open_interest'),
        put_call_volumen: volCall > 0 ? r2(volPut / volCall) : null,
        sin_open_interest: lista.filter((c) => c.volumen >= MIN_VOLUMEN && c.open_interest === 0).length,
        inusuales,
    };
};

// GET /opciones/actividad-inusual?ticker=WMT&dias=60
// obtenerActividad: valida el ticker y los días (1 a 180, por defecto 60), pide la cadena al broker y arma la lista.
export const obtenerActividad = async (query = {}, ahora = new Date()) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=WMT).');
    if (!TICKER_VALIDO.test(ticker)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    const dias = query.dias == null ? 60 : Number(query.dias);
    if (!Number.isInteger(dias) || dias < 1 || dias > 180) throw boom.badRequest('dias debe ser un entero entre 1 y 180.');
    // Ventana de vencimientos: de hoy a hoy + dias (ej. 60 días → 60 × 86,400,000 ms).
    const desde = iso(ahora);
    const hasta = iso(new Date(ahora.getTime() + dias * DIA));

    // Alpaca da el open interest aparte (Trading API); Webull lo trae en el propio snapshot de cada contrato.
    const esAlpaca = etiquetaBroker() === 'Alpaca';
    const [cadena, contratosOi] = await Promise.all([
        getBroker('alpaca').obtenerCadena(ticker, { vencimiento_desde: desde, vencimiento_hasta: hasta }),
        esAlpaca ? datos.obtenerContratos(ticker, { desde, hasta }) : Promise.resolve([]),
    ]);
    if (!esAlpaca && !Object.values(cadena?.snapshots ?? {}).some((s) => s?.openInterest != null)) {
        throw boom.notImplemented(`${etiquetaBroker()} no entrega open interest: sin datos de actividad de opciones con ${etiquetaBroker()}.`);
    }
    // Mapa símbolo OCC → open interest, para buscar rápido el OI de cada contrato.
    const oiPorOcc = new Map(contratosOi.map((c) => [c.symbol, Number(c.open_interest) || 0]));
    // Acciones que entrega cada contrato (size; si no viene, multiplier). Estándar = 100.
    const tamanoPorOcc = new Map(contratosOi.map((c) => [c.symbol, Number(c.size ?? c.multiplier) || null]));
    const contratos = [];
    for (const [occ, snap] of Object.entries(cadena?.snapshots ?? {})) {
        let meta;
        try { meta = leerOCC(occ); } catch { continue; }
        const bid = snap?.latestQuote?.bp;
        const ask = snap?.latestQuote?.ap;
        contratos.push({
            occ, tipo: meta.tipo, strike: meta.strike, fecha_vencimiento: meta.fecha_vencimiento,
            volumen: snap?.dailyBar?.v ?? 0,
            open_interest: esAlpaca ? (oiPorOcc.get(occ) ?? 0) : (snap?.openInterest ?? 0),
            tamano: esAlpaca ? (tamanoPorOcc.get(occ) ?? null) : null,
            // prima = punto medio (bid + ask) / 2; si no hay cotización, el último precio negociado.
            prima: bid != null && ask != null ? (Number(bid) + Number(ask)) / 2 : (snap?.latestTrade?.p ?? null),
        });
    }
    const r = calcularActividad(contratos, desde);
    return {
        ticker, desde, hasta, contratos: contratos.length,
        criterio: `volumen del día ≥ ${MIN_VOLUMEN} contratos y volumen / open interest ≥ ${MIN_RATIO}`,
        ...r,
        // Solo se regresan los 15 más fuertes [Equipo] para no saturar la pantalla; total_inusuales dice cuántos hubo en total.
        inusuales: r.inusuales.slice(0, 15),
        total_inusuales: r.inusuales.length,
    };
};
