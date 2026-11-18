// =====================================================================================================
// ARCHIVO: services/brokersEstado.service.js  →  ESTADO DE LOS BROKERS
// QUÉ HACE: dice qué brokers tienen sus llaves en el .env y si están en modo paper (práctica) o real.
// POR QUÉ: la PWA lo usa para el selector de broker; NO llama al broker, solo revisa que las variables existan.
// =====================================================================================================
// GET /brokers: qué brokers puede usar la API y si están configurados, para el selector de la PWA.
// Solo lee el .env: NO llama a ningún broker y NUNCA regresa llaves (solo si existen).
import config from '../../../config/config.js';

// host: saca el dominio de una URL (https://paper-api.alpaca.markets/v2 → paper-api.alpaca.markets). Si la URL está mal, ''.
const host = (url) => { try { return new URL(url).hostname; } catch { return ''; } };

export const estadoBrokers = (actual = 'alpaca') => {
    // Cómo se sabe el modo: Alpaca → el dominio dice "paper"; Webull → dice "sandbox"; IBKR → las cuentas de práctica empiezan con "DU".
    const alpacaPaper = /paper/i.test(host(config.ALPACA_TRADING_URL));
    const webullSandbox = /sandbox/i.test(host(config.WEBULL_API_URL));
    const ibkrPaper = /^DU/i.test(String(config.IBKR_ACCOUNT_ID ?? ''));
    return {
        actual, // el de la cabecera x-broker de esta petición (sin cabecera: alpaca)
        brokers: [
            {
                id: 'alpaca',
                nombre: 'Alpaca',
                configurado: Boolean(config.ALPACA_KEY_ID && config.ALPACA_SECRET_KEY),
                modo: alpacaPaper ? 'paper' : 'real',
                falta: config.ALPACA_KEY_ID && config.ALPACA_SECRET_KEY ? null : 'ALPACA_KEY_ID y ALPACA_SECRET_KEY',
            },
            {
                id: 'webull',
                nombre: 'Webull',
                configurado: Boolean(config.WEBULL_APP_KEY && config.WEBULL_APP_SECRET),
                modo: config.WEBULL_SIMULADO ? 'simulado' : webullSandbox ? 'paper' : 'real',
                falta: config.WEBULL_APP_KEY && config.WEBULL_APP_SECRET ? null : 'WEBULL_APP_KEY y WEBULL_APP_SECRET (o quita WEBULL_SIMULADO=false para usar el simulado)',
            },
            {
                id: 'ibkr',
                nombre: 'Interactive Brokers',
                configurado: Boolean(config.IBKR_ACCOUNT_ID),
                modo: config.IBKR_ACCOUNT_ID ? (ibkrPaper ? 'paper' : 'real') : 'paper',
                falta: config.IBKR_ACCOUNT_ID ? null : 'IBKR_ACCOUNT_ID (y el Client Portal Gateway corriendo)',
            },
        ],
    };
};
