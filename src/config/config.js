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
    // Webull (Fase 7). Sin llaves, el adaptador responde 503 "Webull no está configurado".
    // Por defecto el sandbox (paper); con el host real no manda órdenes salvo WEBULL_PERMITIR_REAL=true.
    WEBULL_APP_KEY: process.env.WEBULL_APP_KEY,
    WEBULL_APP_SECRET: process.env.WEBULL_APP_SECRET,
    WEBULL_ACCOUNT_ID: process.env.WEBULL_ACCOUNT_ID, // vacío = la primera cuenta de /trading/accounts/list
    WEBULL_API_URL: String(process.env.WEBULL_API_URL || 'https://api.sandbox.webull.com').trim().replace(/\/+$/, ''),
    WEBULL_DATA_URL: process.env.WEBULL_DATA_URL ? String(process.env.WEBULL_DATA_URL).trim().replace(/\/+$/, '') : undefined, // vacío = la de WEBULL_API_URL
    WEBULL_PERMITIR_REAL: process.env.WEBULL_PERMITIR_REAL === 'true',
    WEBULL_TIMEOUT_MS: Number(process.env.WEBULL_TIMEOUT_MS) > 0 ? Number(process.env.WEBULL_TIMEOUT_MS) : 15000,
    WEBULL_MAX_CONTRATOS: Number(process.env.WEBULL_MAX_CONTRATOS) > 0 ? Number(process.env.WEBULL_MAX_CONTRATOS) : 200,
    // Interactive Brokers (Fase 7) por el Client Portal Gateway corriendo en esta misma computadora.
    // Sin IBKR_ACCOUNT_ID el adaptador responde 503 "IBKR no está configurado". Solo cuentas paper (DU...).
    IBKR_GATEWAY_URL: String(process.env.IBKR_GATEWAY_URL || 'https://localhost:5000/v1/api').trim().replace(/\/+$/, ''),
    IBKR_ACCOUNT_ID: process.env.IBKR_ACCOUNT_ID,
    IBKR_VERIFICAR_TLS: process.env.IBKR_VERIFICAR_TLS === 'true', // el gateway usa certificado autofirmado
    IBKR_PERMITIR_REAL: process.env.IBKR_PERMITIR_REAL === 'true', // false = nunca manda órdenes a cuentas reales
    IBKR_TIMEOUT_MS: Number(process.env.IBKR_TIMEOUT_MS) > 0 ? Number(process.env.IBKR_TIMEOUT_MS) : 15000,
    IBKR_MAX_STRIKES: Number(process.env.IBKR_MAX_STRIKES) > 0 ? Number(process.env.IBKR_MAX_STRIKES) : 12,
    // Autenticación (POST /auth). Sin JWT_SECRET las rutas protegidas responden 503 (nunca quedan abiertas).
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_EXPIRA: process.env.JWT_EXPIRA || '8h',
    // Seguridad HTTP
    CORS_ORIGENES: lista(process.env.CORS_ORIGENES),
    TRUST_PROXY: Number(process.env.TRUST_PROXY) >= 0 ? Number(process.env.TRUST_PROXY) : 0,
};
