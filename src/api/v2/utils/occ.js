// =====================================================================================================
// ARCHIVO: utils/occ.js  →  ARMAR Y LEER EL "NOMBRE" OFICIAL DE UN CONTRATO DE OPCIONES
// QUÉ: cada opción en EE.UU. tiene un símbolo único definido por la OCC (la cámara de compensación).
// POR QUÉ: Alpaca pide y regresa las opciones con ese símbolo; hay que construirlo y descifrarlo.
// =====================================================================================================
// Utilidades para símbolos OCC (Options Clearing Corporation).
// Formato: TICKER + AAMMDD + C|P + STRIKE*1000 (8 dígitos).
// Ej: AAPL261218C00110000 → AAPL, 2026-12-18, CALL, strike 110.00

// pad(n, w): rellena con ceros a la izquierda hasta w dígitos. Ej. pad(7, 2) = '07'; pad(110000, 8) = '00110000'.
const pad = (n, w) => String(n).padStart(w, '0');

// construirOCC: { ticker, fecha_vencimiento, tipo, strike } → símbolo OCC.
//   PASOS: ticker en mayúsculas (1 a 6 caracteres) + año de 2 dígitos + mes + día + C o P + strike × 1000 con 8 dígitos.
//   POR QUÉ × 1000: el estándar OCC guarda el strike sin punto decimal con 3 decimales (110.00 → 00110000;
//     22.50 → 00022500).
//   Se usa getUTC... para que la fecha no cambie de día por la zona horaria de México.
//   VARIABLES: t = ticker; d = fecha; yy, mm, dd = año, mes, día; tIPO = tipo en mayúsculas; c = 'C' o 'P';
//     k = strike × 1000 redondeado.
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

// leerOCC: símbolo OCC → { ticker, fecha_vencimiento, tipo, strike } (lo contrario de construirOCC).
//   La expresión regular separa: ([letras]) (6 dígitos de fecha) (C o P) (8 dígitos de strike).
//   El año se arma como 2000 + los 2 dígitos (26 → 2026). El strike se divide entre 1000.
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
