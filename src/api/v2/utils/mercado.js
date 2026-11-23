// =====================================================================================================
// ARCHIVO: utils/mercado.js  →  ¿ESTÁ ABIERTO EL MERCADO DE OPCIONES DE ESTADOS UNIDOS?
// QUÉ HACE: con la hora de Nueva York dice si la bolsa está en horario regular (lunes a viernes, 9:30 a 16:00),
//   descontando los días festivos y los días que cierra temprano (13:00).
// POR QUÉ: con el mercado cerrado Alpaca deja de cotizar muchos contratos (sin bid/ask) y una orden "day" no se
//   llena; rolar en ese momento escogía contratos con precios viejos o daba un error de estructura que confundía.
// FUENTE [Estándar]: calendario publicado de la NYSE. Hay que agregar los años nuevos cuando se publiquen.
// =====================================================================================================

// Días SIN mercado (fecha de Nueva York, AAAA-MM-DD)
export const FESTIVOS_NYSE = new Set([
    // 2026
    '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
    '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    // 2027
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
    '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

// Días que la bolsa cierra a las 13:00 de Nueva York (día después de Thanksgiving y víspera de Navidad)
export const CIERRE_TEMPRANO_NYSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

export const APERTURA_MIN = 9 * 60 + 30;   // 9:30 = 570 minutos
export const CIERRE_MIN = 16 * 60;         // 16:00 = 960 minutos
export const CIERRE_TEMPRANO_MIN = 13 * 60; // 13:00 = 780 minutos

// horaNuevaYork: fecha (AAAA-MM-DD), día de la semana y minutos desde la medianoche, en la hora de Nueva York
//   (Intl ya considera el horario de verano).
export const horaNuevaYork = (ahora = new Date()) => {
    const p = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
            weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(ahora).map((x) => [x.type, x.value])
    );

    return { fecha: `${p.year}-${p.month}-${p.day}`, dia: p.weekday, minutos: Number(p.hour) * 60 + Number(p.minute) };
};

// estadoMercado: { abierto, motivo } — motivo explica por qué está cerrado (para mostrarlo al usuario).
export const estadoMercado = (ahora = new Date()) => {
    const { fecha, dia, minutos } = horaNuevaYork(ahora);

    if (dia === 'Sat' || dia === 'Sun') return { abierto: false, motivo: 'es fin de semana' };
    if (FESTIVOS_NYSE.has(fecha)) return { abierto: false, motivo: `es día festivo de la bolsa (${fecha})` };

    const cierre = CIERRE_TEMPRANO_NYSE.has(fecha) ? CIERRE_TEMPRANO_MIN : CIERRE_MIN;

    if (minutos < APERTURA_MIN) return { abierto: false, motivo: 'todavía no abre (abre a las 9:30 de Nueva York)' };
    if (minutos >= cierre) {
        return {
            abierto: false,
            motivo: cierre === CIERRE_TEMPRANO_MIN
                ? 'ya cerró (hoy cierra temprano, a las 13:00 de Nueva York)'
                : 'ya cerró (cierra a las 16:00 de Nueva York)',
        };
    }

    return { abierto: true, motivo: null };
};

export const mercadoAbierto = (ahora = new Date()) => estadoMercado(ahora).abierto;
