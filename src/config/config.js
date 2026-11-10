import dotenv from 'dotenv';
dotenv.config();

// Quita "/" finales y un "/v2" final: así funciona igual si en el .env la URL trae /v2 o no.
// El adaptador de Alpaca agrega la versión correcta de cada endpoint (/v2 o /v1beta1).
const baseAlpaca = (url, porDefecto) =>
    String(url || porDefecto).trim().replace(/\/+$/, '').replace(/\/v2$/i, '');

// "a, b ,c" -> ['a', 'b', 'c']
const lista = (valor) =>
    String(valor || '').split(',').map((x) => x.trim()).filter(Boolean);

export default {
    HOST: process.env.HOST || 'localhost',
    PORT: process.env.PORT || 3020,
    API_URL: process.env.API_URL || '/api/v1',
    NODE_ENV: process.env.NODE_ENV || 'development',
    CONNECTION_STRING: process.env.CONNECTION_STRING || 'mongodb://localhost:27017/?serverSelectionTimeoutMS=5000&connectTimeoutMS=10000',
    DATABASE: process.env.DATABASE || 'db_default',
    DB_USER: process.env.DB_USER || 'admin',
    DB_PASSWORD: process.env.DB_PASSWORD || 'admin',
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_KEY: process.env.SUPABASE_KEY,
    // Alpaca (paper trading). Llaves sin valor por defecto; URLs base SIN versión.
    ALPACA_KEY_ID: process.env.ALPACA_KEY_ID,
    ALPACA_SECRET_KEY: process.env.ALPACA_SECRET_KEY,
    ALPACA_TRADING_URL: baseAlpaca(process.env.ALPACA_TRADING_URL, 'https://paper-api.alpaca.markets'),
    ALPACA_DATA_URL: baseAlpaca(process.env.ALPACA_DATA_URL, 'https://data.alpaca.markets'),
    ALPACA_TIMEOUT_MS: Number(process.env.ALPACA_TIMEOUT_MS) > 0 ? Number(process.env.ALPACA_TIMEOUT_MS) : 15000,
    // Seguridad HTTP
    CORS_ORIGENES: lista(process.env.CORS_ORIGENES),
    TRUST_PROXY: Number(process.env.TRUST_PROXY) >= 0 ? Number(process.env.TRUST_PROXY) : 0,
};