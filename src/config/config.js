import dotenv from 'dotenv';
dotenv.config();
export default {
    HOST: process.env.HOST || 'localhost',
    PORT: process.env.PORT || 3020,
    API_URL: process.env.API_URL || '/api/v1',
    CONNECTION_STRING: process.env.CONNECTION_STRING || 'mongodb://localhost:27017/?serverSelectionTimeoutMS=5000&connectTimeoutMS=10000',
    DATABASE: process.env.DATABASE || 'db_default', 
    DB_USER: process.env.DB_USER || 'admin',
    DB_PASSWORD: process.env.DB_PASSWORD || 'admin',
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_KEY: process.env.SUPABASE_KEY,
    // Alpaca (paper trading). Llaves sin valor por defecto; URLs con el valor de paper por defecto.
    ALPACA_KEY_ID: process.env.ALPACA_KEY_ID,
    ALPACA_SECRET_KEY: process.env.ALPACA_SECRET_KEY,
    ALPACA_TRADING_URL: process.env.ALPACA_TRADING_URL || 'https://paper-api.alpaca.markets',
    ALPACA_DATA_URL: process.env.ALPACA_DATA_URL || 'https://data.alpaca.markets',
   
}