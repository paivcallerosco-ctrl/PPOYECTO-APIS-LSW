// Utilidades para símbolos OCC (Options Clearing Corporation).
// Formato: TICKER + AAMMDD + C|P + STRIKE*1000 (8 dígitos).
// Ej: AAPL261218C00110000 → AAPL, 2026-12-18, CALL, strike 110.00

const pad = (n, w) => String(n).padStart(w, '0');

export const construirOCC = ({ ticker, fecha_vencimiento, tipo, strike }) => {
    if (!ticker) throw new RangeError('ticker es obligatorio.');
    const t = String(ticker).toUpperCase().trim();
    if (!/^[A-Z0-9.\-]{1,6}$/.test(t)) throw new RangeError('ticker inválido para OCC.');

    const d = new Date(fecha_vencimiento);
    if (isNaN(d)) throw new RangeError('fecha_vencimiento inválida.');
    const yy = String(d.getUTCFullYear()).slice(-2);
    const mm = pad(d.getUTCMonth() + 1, 2);
    const dd = pad(d.getUTCDate(), 2);

    const tIPO = String(tipo ?? '').toUpperCase();
    if (!['CALL', 'PUT'].includes(tIPO)) throw new RangeError('tipo debe ser CALL o PUT.');
    const c = tIPO === 'CALL' ? 'C' : 'P';

    const k = Math.round(Number(strike) * 1000);
    if (!Number.isFinite(k) || k <= 0) throw new RangeError('strike inválido.');

    return `${t}${yy}${mm}${dd}${c}${pad(k, 8)}`;
};

export const leerOCC = (simbolo) => {
    const s = String(simbolo ?? '').toUpperCase().trim();
    const m = s.match(/^([A-Z0-9.\-]+?)(\d{6})([CP])(\d{8})$/);
    if (!m) throw new RangeError(`Símbolo OCC inválido: ${simbolo}`);
    const [, ticker, fecha, tipo, strike] = m;
    const yyyy = 2000 + Number(fecha.slice(0, 2));
    return {
        ticker,
        fecha_vencimiento: `${yyyy}-${fecha.slice(2, 4)}-${fecha.slice(4, 6)}`,
        tipo: tipo === 'C' ? 'CALL' : 'PUT',
        strike: Number(strike) / 1000,
    };
};
