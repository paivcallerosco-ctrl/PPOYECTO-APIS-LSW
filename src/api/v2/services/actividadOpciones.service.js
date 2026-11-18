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
const iso = (d) => d.toISOString().slice(0, 10);
// r2: redondea a 2 decimales. x × 100 → redondea → ÷ 100 (ej. 2.456 → 245.6 → 246 → 2.46).
const r2 = (x) => Math.round(x * 100) / 100;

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
export const calcularActividad = (contratos) => {
    const lista = (contratos ?? []).map((c) => {
        const vol = Number(c.volumen) || 0;
        const oi = Number(c.open_interest) || 0;
        const ratio = oi > 0 ? vol / oi : (vol > 0 ? Infinity : 0);
        return { ...c, volumen: vol, open_interest: oi, ratio, prima_total: c.prima != null ? r2(vol * Number(c.prima) * 100) : null };
    });
    const suma = (tipo, campo) => lista.filter((c) => c.tipo === tipo).reduce((s, c) => s + c[campo], 0);
    const volCall = suma('CALL', 'volumen');
    const volPut = suma('PUT', 'volumen');
    // Inusual = volumen ≥ 100 Y con OI reportado Y ratio ≥ 1. Se ordena del ratio más alto al más bajo (empate: más volumen).
    const inusuales = lista
        .filter((c) => c.volumen >= MIN_VOLUMEN && c.open_interest > 0 && c.ratio >= MIN_RATIO)
        .sort((a, b) => b.ratio - a.ratio || b.volumen - a.volumen)
        .map((c) => ({ ...c, ratio: r2(c.ratio) }));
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
            // prima = punto medio (bid + ask) / 2; si no hay cotización, el último precio negociado.
            prima: bid != null && ask != null ? (Number(bid) + Number(ask)) / 2 : (snap?.latestTrade?.p ?? null),
        });
    }
    const r = calcularActividad(contratos);
    return {
        ticker, desde, hasta, contratos: contratos.length,
        criterio: `volumen del día ≥ ${MIN_VOLUMEN} contratos y volumen / open interest ≥ ${MIN_RATIO}`,
        ...r,
        // Solo se regresan los 15 más fuertes [Equipo] para no saturar la pantalla; total_inusuales dice cuántos hubo en total.
        inusuales: r.inusuales.slice(0, 15),
        total_inusuales: r.inusuales.length,
    };
};
