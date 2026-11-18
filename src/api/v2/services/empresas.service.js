// GET /empresas/:ticker/nombre: el nombre de una empresa para el encabezado del Screener.
// La PWA ya trae los nombres de las empresas de la base (underlyings) o de su lista de respaldo; este servicio es para
// las demás (por ejemplo las del universo automático de 500, como TM). El nombre sale de Alpaca y se limpia:
// "Toyota Motor Corporation American Depositary Shares" → "Toyota Motor Corporation".
// Se guarda en memoria 7 días (un nombre casi nunca cambia) para no preguntarle a Alpaca cada vez.
import boom from '@hapi/boom';
import * as alpacaUniverso from './brokers/alpaca.universo.js';

const VIGENCIA_MS = 7 * 24 * 60 * 60 * 1000;
const MAXIMO_EN_MEMORIA = 2000;
const memoria = new Map(); // ticker → { resultado, expira }

// Lo que Alpaca agrega al nombre y que no es parte del nombre de la empresa (todo lo que sigue también se quita)
const SOBRANTE = /\s+(Class [A-Z]\b|Series [A-Z]\b|Common Stock|Common Shares|Ordinary Shares?|Capital Stock|American Deposit[ao]ry (Shares?|Receipts?)|Sponsored ADR|Depositary Shares|ADRs?\b|ADSs?\b|Each Representing|Units?\b|Warrants?\b|\(The\)).*$/i;

/** "Alphabet Inc. Class A Common Stock" → "Alphabet Inc." (si queda vacío, regresa el original). */
export const limpiarNombre = (nombre) => {
    const original = String(nombre ?? '').trim();
    const limpio = original.replace(SOBRANTE, '').replace(/[\s,\-–]+$/, '').trim();
    return limpio || original;
};

const normalizarTicker = (valor) => {
    const ticker = String(valor ?? '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) throw boom.badRequest('ticker inválido (ej. AAPL, NVDA, BRK.B).');
    return ticker;
};

export const obtenerNombre = async (valor) => {
    const ticker = normalizarTicker(valor);
    const guardado = memoria.get(ticker);
    if (guardado && Date.now() < guardado.expira) return { ...guardado.resultado, desde_memoria: true };

    const activo = await alpacaUniverso.obtenerActivo(ticker); // 404 si Alpaca no la tiene, 503 sin llaves
    const resultado = {
        ticker,
        nombre: limpiarNombre(activo.name) || ticker,
        nombre_completo: activo.name || null,
        bolsa: activo.exchange || null,
        fuente: 'alpaca',
    };

    memoria.set(ticker, { resultado, expira: Date.now() + VIGENCIA_MS });
    // Se conservan solo los más recientes (un Map recuerda el orden de inserción)
    while (memoria.size > MAXIMO_EN_MEMORIA) memoria.delete(memoria.keys().next().value);

    return { ...resultado, desde_memoria: false };
};

// Solo para las pruebas: olvida los nombres guardados
export const reiniciarNombres = () => memoria.clear();
