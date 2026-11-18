// =====================================================================================================
// ARCHIVO: services/diagnostico.service.js  →  DIAGNÓSTICO DEL BROKER PASO POR PASO
// QUÉ HACE: prueba en orden llaves, cuenta, precio, velas, cadena, noticias y recomendador; de cada paso dice si
//   funcionó, cuántos ms tardó y el error exacto si falló.
// POR QUÉ: para no adivinar dónde se rompe cuando las recomendaciones salen vacías.
// =====================================================================================================
// GET /mercado/diagnostico?ticker=TSLA&broker=webull — revisa, paso por paso, si el broker entrega lo que necesitan las
// recomendaciones: llaves, cuenta, precio, velas de 2 años, cadena de opciones (con y sin cotización), noticias, y al final
// el resultado del recomendador para esa empresa. Cada paso dice si funcionó, cuánto tardó y el motivo exacto si no.
// Sirve para no adivinar: se abre en el navegador y se ve dónde se rompe. NUNCA regresa llaves ni secretos.
import config from '../../../config/config.js';
import { conContexto, obtenerContexto } from '../../../middlewares/contexto.middleware.js';
import { getBroker, getBrokerDatos } from './brokers/index.js';
import { obtenerRecomendaciones } from './recomendaciones.service.js';

const BROKERS = ['alpaca', 'webull', 'ibkr'];
// Una estrategia "no apta" también es una evaluación exitosa. No confundir filtros financieros con un fallo técnico.
// "Evaluadas" = las 4 estrategias (Wheel, PMCC, Ratio, Gamma) salieron como aptas o no aptas; no apta NO es un error.
export const recomendacionesEvaluadas = (r) =>
    Array.isArray(r?.estrategias_aptas) && Array.isArray(r?.estrategias_no_aptas)
    && r.estrategias_aptas.length + r.estrategias_no_aptas.length === 4;
const host = (url) => { try { return new URL(url).host; } catch { return null; } };
const dias = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);

// Corre un paso y lo resume: { paso, ok, ms, ...detalle } o { paso, ok: false, ms, error }
// paso: corre una función, mide cuánto tarda (Date.now() al final − al inicio) y regresa { ok, ms, detalle o error }.
const paso = async (nombre, fn) => {
    const t0 = Date.now();
    try {
        const detalle = await fn();
        return { paso: nombre, ok: detalle?.ok !== false, ms: Date.now() - t0, ...detalle };
    } catch (error) {
        const msg = error?.isBoom ? error.output.payload.message : String(error?.message ?? error);
        return { paso: nombre, ok: false, ms: Date.now() - t0, error: msg.slice(0, 300) };
    }
};

// resumenCadena: cuenta cuántos contratos traen bid/ask > 0, delta, IV > 0 y cuántos son estimados.
const resumenCadena = (snapshots = {}) => {
    const v = Object.values(snapshots);
    const conCot = v.filter((s) => Number(s?.latestQuote?.bp) > 0 && Number(s?.latestQuote?.ap) > 0).length;
    const conGriegas = v.filter((s) => Number.isFinite(Number(s?.greeks?.delta)) && s?.greeks?.delta !== null).length;
    const conIv = v.filter((s) => Number(s?.impliedVolatility) > 0).length;
    const estimados = v.filter((s) => s?.estimado).length;
    return { contratos: v.length, con_bid_ask: conCot, con_griegas: conGriegas, con_iv: conIv, estimados };
};

export const diagnosticar = async (query = {}) => {
    const ticker = String(query.ticker ?? 'TSLA').trim().toUpperCase();
    const pedido = String(query.broker ?? obtenerContexto().broker ?? 'alpaca').trim().toLowerCase();
    const broker = BROKERS.includes(pedido) ? pedido : 'alpaca';

    return conContexto({ ...obtenerContexto(), broker }, async () => {
        const pasos = [];
        pasos.push(await paso('configuración', async () => ({
            alpaca: { llaves: Boolean(config.ALPACA_KEY_ID && config.ALPACA_SECRET_KEY), trading: host(config.ALPACA_TRADING_URL), datos: host(config.ALPACA_DATA_URL) },
            webull: {
                llaves: Boolean(config.WEBULL_APP_KEY && config.WEBULL_APP_SECRET),
                simulado: Boolean(config.WEBULL_SIMULADO),
                servidor: host(config.WEBULL_API_URL),
                sandbox: /sandbox/i.test(String(config.WEBULL_API_URL ?? '')),
                cuenta_fija: Boolean(config.WEBULL_ACCOUNT_ID),
                ordenes_reales_permitidas: Boolean(config.WEBULL_PERMITIR_REAL),
            },
            ibkr: { cuenta: Boolean(config.IBKR_ACCOUNT_ID) },
        })));

        const directo = getBroker(broker);
        pasos.push(await paso(`cuenta (${broker})`, async () => {
            const c = await directo.obtenerCuenta();
            return { numero: c?.account_number ? `…${String(c.account_number).slice(-4)}` : null, poder_compra: Number(c?.buying_power) || null, poder_opciones: Number(c?.options_buying_power) || null };
        }));
        pasos.push(await paso(`precio de ${ticker} (${broker})`, async () => {
            const p = (await directo.obtenerSpot([ticker]))?.[ticker];
            return { ok: Number(p) > 0, precio: Number(p) || null };
        }));
        // 504 velas ≈ 2 años bursátiles (252 días hábiles por año × 2); se piden 760 días naturales para cubrirlos.
        // Se exigen 400+ velas para considerar que hay "historia de 2 años" suficiente.
        pasos.push(await paso(`velas 2 años de ${ticker} (${broker})`, async () => {
            const b = (await directo.obtenerBars({ symbols: [ticker], timeframe: '1Day', limit: 504, dias: 760, feed: 'iex' }))?.[ticker] ?? [];
            return { ok: b.length >= 400, velas: b.length, desde: b[0]?.t?.slice(0, 10) ?? null, hasta: b.at(-1)?.t?.slice(0, 10) ?? null, nota: b.length < 400 ? 'Se necesitan 400+ para la historia de 2 años.' : undefined };
        }));
        // Cadena con vencimientos de 20 a 60 días: es el rango que usan las estrategias.
        pasos.push(await paso(`cadena de opciones de ${ticker} (${broker}, sin completar)`, async () => {
            const r = resumenCadena((await directo.obtenerCadena(ticker, { vencimiento_desde: dias(20), vencimiento_hasta: dias(60) }))?.snapshots);
            return { ok: r.contratos > 0, ...r, nota: r.contratos && !r.con_bid_ask ? 'Llegan contratos sin bid/ask: mercado cerrado o plan sin datos de opciones.' : undefined };
        }));
        // 168 horas = 7 días × 24 h (noticias de la última semana).
        pasos.push(await paso(`noticias de ${ticker} (${broker})`, async () => {
            const n = await directo.obtenerNoticias({ symbols: [ticker], horas: 168 });
            return { noticias: n.length, ultima: n[0]?.titular?.slice(0, 90) ?? null };
        }));

        // Lo que de verdad usan las recomendaciones: datos con respaldo de Alpaca + precio teórico
        pasos.push(await paso(`datos para recomendar (${broker} + respaldo)`, async () => {
            const datos = getBrokerDatos(broker);
            const velas = (await datos.obtenerBars({ symbols: [ticker], timeframe: '1Day', limit: 504, dias: 760, feed: 'iex' }))?.[ticker] ?? [];
            const cadena = resumenCadena((await datos.obtenerCadena(ticker, { vencimiento_desde: dias(20), vencimiento_hasta: dias(60) }))?.snapshots);
            return { ok: velas.length >= 400 && cadena.contratos > 0, velas: velas.length, ...cadena, respaldo_alpaca: obtenerContexto().datosRespaldo ?? [] };
        }));
        pasos.push(await paso(`recomendaciones de ${ticker} (${broker})`, async () => {
            const r = await obtenerRecomendaciones({ ticker, refrescar: true });
            return {
                ok: recomendacionesEvaluadas(r),
                aptas: r?.resumen?.aptas ?? [],
                no_aptas: r?.resumen?.no_aptas ?? [],
                motivos: Object.fromEntries((r?.estrategias_no_aptas ?? []).map((e) => [e.estrategia, (e.motivos ?? [e.motivo]).filter(Boolean).join(' · ').slice(0, 200)])),
                avisos: [r?.fuente_datos?.respaldo_alpaca, r?.fuente_datos?.precios_teoricos].filter(Boolean),
            };
        }));

        const fallas = pasos.filter((p) => !p.ok).map((p) => p.paso);
        return {
            broker, ticker, revisado_en: new Date().toISOString(),
            resultado: fallas.length ? `Fallan ${fallas.length} paso(s): ${fallas.join(', ')}.` : 'Todo funciona con este broker.',
            pasos,
        };
    });
};
