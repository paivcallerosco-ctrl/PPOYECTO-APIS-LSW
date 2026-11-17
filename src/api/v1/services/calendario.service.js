// Calendario de eventos de una empresa, solo con fechas reales o de regla fija:
//   - ex-dividendo: Alpaca Corporate Actions (cash_dividend)
//   - vencimientos mensuales de opciones (OpEx): tercer viernes de cada mes (regla del mercado)
//   - juntas FOMC: calendario oficial publicado por la Reserva Federal
//   - resultados trimestrales: Finnhub, SOLO si hay FINNHUB_API_KEY en el .env; si no, null (no se inventa)
import boom from '@hapi/boom';
import config from '../../../config/config.js';
import * as datos from './brokers/alpaca.datos.js';
import { etiquetaBroker, getBroker } from './brokers/index.js';

const TICKER_VALIDO = /^[A-Za-z][A-Za-z.]{0,9}$/;
const DIA = 86400000;

// Calendario oficial de juntas del FOMC 2026 (día del anuncio de tasa = segundo día de la junta).
// Fuente: federalreserve.gov/monetarypolicy/fomccalendars.htm. Las de 2027 se agregan cuando la Fed las publique.
export const FOMC = ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09'];

const iso = (d) => d.toISOString().slice(0, 10);

/** Tercer viernes del mes (mes 0–11) en ISO. */
export const tercerViernes = (anio, mes) => {
    const d = new Date(Date.UTC(anio, mes, 1));
    const primerViernes = 1 + ((5 - d.getUTCDay() + 7) % 7);
    return iso(new Date(Date.UTC(anio, mes, primerViernes + 14)));
};

/** Los próximos n vencimientos mensuales (tercer viernes) a partir de hoy (incluye hoy si es vencimiento). */
export const proximosOpex = (hoy, n = 3) => {
    const d = new Date(`${hoy}T00:00:00Z`);
    const out = [];
    for (let k = 0; out.length < n && k < 24; k++) {
        const f = tercerViernes(d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12), (d.getUTCMonth() + k) % 12);
        if (f >= hoy) out.push(f);
    }
    return out;
};

/** Juntas FOMC dentro de los próximos `dias` días. */
export const proximasFomc = (hoy, dias = 120) => {
    const limite = iso(new Date(Date.parse(`${hoy}T00:00:00Z`) + dias * DIA));
    return FOMC.filter((f) => f >= hoy && f <= limite);
};

/** De la lista de dividendos de Alpaca: el próximo ex-dividendo (>= hoy) y el último pagado. */
export const resumirDividendos = (lista, hoy) => {
    const norm = (lista ?? [])
        .filter((x) => x?.ex_date)
        .map((x) => ({ ex_dividendo: x.ex_date, pago: x.payable_date ?? null, registro: x.record_date ?? null, monto: x.rate != null ? Number(x.rate) : null }))
        .sort((a, b) => a.ex_dividendo.localeCompare(b.ex_dividendo));
    return {
        proximo: norm.find((x) => x.ex_dividendo >= hoy) ?? null,
        ultimo: [...norm].reverse().find((x) => x.ex_dividendo < hoy) ?? null,
    };
};

/** Próxima fecha de resultados con Finnhub (opcional). null si no hay llave o no hay fecha. */
const proximosResultados = async (ticker, hoy) => {
    const llave = process.env.FINNHUB_API_KEY;
    if (!llave) return null;
    const hasta = iso(new Date(Date.parse(`${hoy}T00:00:00Z`) + 120 * DIA));
    const params = new URLSearchParams({ from: hoy, to: hasta, symbol: ticker, token: llave });
    try {
        const res = await fetch(`https://finnhub.io/api/v1/calendar/earnings?${params}`, { signal: AbortSignal.timeout(config.ALPACA_TIMEOUT_MS) });
        if (!res.ok) return null;
        const data = await res.json();
        const r = (data?.earningsCalendar ?? []).filter((e) => e?.date >= hoy).sort((a, b) => a.date.localeCompare(b.date))[0];
        return r ? { fecha: r.date, horario: r.hour || null, fuente: 'Finnhub' } : null;
    } catch {
        return null; // Finnhub es opcional: si falla, simplemente no se muestra
    }
};

// GET /calendario?ticker=WMT
export const obtenerCalendario = async (query = {}, ahora = new Date()) => {
    const ticker = String(query.ticker ?? '').trim().toUpperCase();
    if (!ticker) throw boom.badRequest('ticker es obligatorio (ej. ?ticker=WMT).');
    if (!TICKER_VALIDO.test(ticker)) throw boom.badRequest(`ticker inválido: ${ticker}`);
    const hoy = iso(ahora);
    const desde = iso(new Date(ahora.getTime() - 400 * DIA));
    const hasta = iso(new Date(ahora.getTime() + 120 * DIA));

    // Dividendos del broker activo: Alpaca (corporate actions) o Webull (calendario de dividendos); sin respaldo cruzado
    const broker = etiquetaBroker();
    const esAlpaca = broker === 'Alpaca';
    const adaptador = esAlpaca ? null : getBroker('alpaca');
    const [dividendos, resultados] = await Promise.all([
        esAlpaca
            ? datos.obtenerDividendos(ticker, { desde, hasta })
            : (typeof adaptador.obtenerDividendos === 'function' ? adaptador.obtenerDividendos(ticker, { desde, hasta }).catch(() => null) : Promise.resolve(null)),
        proximosResultados(ticker, hoy),
    ]);
    return {
        ticker,
        hoy,
        dividendos: resumirDividendos(dividendos, hoy),
        opex: proximosOpex(hoy, 3),
        fomc: proximasFomc(hoy, 120),
        resultados,
        fuentes: { dividendos: esAlpaca ? 'Alpaca (corporate actions)' : (dividendos ? `${broker} (calendario de dividendos)` : `sin datos (${broker})`), fomc: 'Reserva Federal (calendario oficial 2026)', resultados: resultados ? 'Finnhub' : null },
    };
};
